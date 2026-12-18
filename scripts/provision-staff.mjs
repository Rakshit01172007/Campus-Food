import { randomBytes } from "node:crypto";
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";

const managed = "campusfood-managed-v1";
const entries = [
  ["CampusFood Admin", "admin", "admin"],
  ["Ghar Ka Swaad", "gharkaswaad", "owner", "ghar-ka-swaad"],
  ["FitClub Kitchen", "fitclub", "owner", "fitclub-kitchen"],
  ["Campus Brew", "campusbrew", "owner", "campus-brew-cafe"],
  ["Hungry Corner", "hungrycorner", "owner", "the-hungry-corner"],
  ["Campus Culinary Cafe", "culinarycafe", "owner", "campus-culinary-cafe"],
  ["HM Intern", "hmintern", "intern", "campus-culinary-cafe"],
];

async function request(path, method = "GET", payload, key = process.env.SUPABASE_SECRET_KEY) {
  const origin = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL);
  if (origin.protocol !== "https:" || !origin.hostname.endsWith(".supabase.co") || !key) {
    throw new Error("Hosted Supabase URL and API key are required.");
  }
  const response = await fetch(new URL("/auth/v1/" + path, origin), {
    method, headers: { apikey: key, "Content-Type": "application/json" },
    body: payload === undefined ? undefined : JSON.stringify(payload), signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) {
    const info = await response.json().catch(() => ({}));
    const safeCode = typeof info.error_code === "string" && /^[a-z_]+$/.test(info.error_code) ? " " + info.error_code : "";
    throw new Error("Supabase Auth returned " + response.status + safeCode + ".");
  }
  return response.json();
}

function protect(file) {
  if (process.platform !== "win32") return;
  const who = execFileSync("whoami.exe", ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true });
  const sid = /S-1-[0-9-]+/.exec(who)?.[0];
  if (!sid) throw new Error("The Windows account SID could not be determined.");
  try {
    execFileSync("icacls.exe", [file, "/inheritance:r", "/grant:r", "*" + sid + ":F"], { stdio: "ignore", windowsHide: true });
    const permissions = execFileSync("icacls.exe", [file], { encoding: "utf8", windowsHide: true });
    const current = /^"([^"]+)"/.exec(who.trim())?.[1];
    const rules = permissions.split(/\r?\n/).filter(line => /:\([A-Z]+\)/.test(line));
    if (!current || rules.length !== 1 || !rules[0].toLowerCase().trimEnd().endsWith(current.toLowerCase() + ":(f)")) {
      throw new Error("Unexpected Windows ACL.");
    }
  } catch {
    throw new Error("The credential file could not be restricted to the current Windows user.");
  }
}

async function allUsers() {
  const users = [];
  for (let page = 1; ; page++) {
    const result = await request("admin/users?page=" + page + "&per_page=100");
    users.push(...result.users);
    if (result.users.length < 100) return users;
  }
}

async function run() {
  const { values: args } = parseArgs({ options: {
    "base-email": { type: "string" },
    credentials: { type: "string" },
    "confirm-inbox": { type: "boolean" },
    inspect: { type: "boolean" },
    "verify-logins": { type: "boolean" },
    "verify-app": { type: "string" },
  } });
  const base = /^([a-z0-9.]+)@gmail\.com$/i.exec(args["base-email"] ?? "");
  if (!base) throw new Error("Specify the authorized Gmail base address with --base-email.");
  const owner = base[0].toLowerCase();
  const planned = entries.map(([name, alias, role, outlet]) => ({
    name, alias, role, outlet, email: base[1].toLowerCase() + "+" + alias + "@gmail.com",
  }));
  const users = await allUsers();
  const inbox = users.find(user => user.email?.toLowerCase() === owner);
  const matched = planned.map(entry => [entry, users.find(user => user.email?.toLowerCase() === entry.email)]);
  if (args.inspect) {
    console.log(JSON.stringify({ baseAccountExists: !!inbox, baseEmailConfirmed: !!inbox?.email_confirmed_at, aliasesPresent: matched.filter(([, user]) => user).length }));
    return;
  }
  if (!args["confirm-inbox"] && !args["verify-logins"] && !args["verify-app"]) throw new Error("Confirm access to the authorized inbox before provisioning.");
  if (!args.credentials || basename(args.credentials) !== "DEMO_CREDENTIALS.local.txt") {
    throw new Error("Specify an absolute private path ending in DEMO_CREDENTIALS.local.txt.");
  }
  const file = resolve(args.credentials);
  if (!existsSync(file)) closeSync(openSync(file, "wx", 0o600));
  protect(file);
  const previous = readFileSync(file, "utf8");
  const records = previous.trim() ? JSON.parse(previous) : {};
  const save = () => writeFileSync(file, JSON.stringify(records, null, 2) + "\n", { mode: 0o600 });

  if (args["verify-app"]) {
    const app = new URL(args["verify-app"]);
    if (!["127.0.0.1", "campus-food-plum.vercel.app"].includes(app.hostname)) throw new Error("Use the CampusFood production URL or loopback.");
    const endpoint = new URL("/api/campus", app);
    for (const [entry, user] of matched) {
      const saved = records[entry.email];
      if (!saved || !user) throw new Error("A provisioned account is missing.");
      const login = await fetch(endpoint, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "authLogin", email: entry.email, password: saved.temporaryPassword }),
      });
      const result = await login.json();
      if (!login.ok || result.state?.staffSetup !== true || result.state.actor) {
        throw new Error(entry.alias + " did not enter the required password setup (" + login.status + ").");
      }
      const cookie = login.headers.getSetCookie().find(value => value.startsWith("campus_auth_session="))?.split(";")[0];
      if (!cookie) throw new Error("The app did not issue an authenticated setup session.");
      for (const body of [
        { action: "outletHours", outlet: entry.outlet ?? "ghar-ka-swaad", hours: "Unauthorized" },
        { action: "accountStatus", id: user.id, suspended: true, confirmed: true },
        { action: "scenario", id: "admin" },
      ]) {
        const rejected = await fetch(endpoint, {
          method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie }, body: JSON.stringify(body),
        });
        if (rejected.status !== 403) throw new Error(entry.alias + " did not block " + body.action + " during setup.");
      }
      await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json", Cookie: cookie },
        body: JSON.stringify({ action: "signOut" }) });
      console.log(entry.alias + " app login and setup-only permissions verified");
    }
    return;
  }

  if (args["verify-logins"]) {
    for (const [entry, user] of matched) {
      const saved = records[entry.email];
      if (!saved || !user) throw new Error("A provisioned account is missing.");
      const result = await request("token?grant_type=password", "POST", {
        email: entry.email, password: saved.temporaryPassword,
      }, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);
      if (result.user?.id !== user.id || result.user?.app_metadata?.campus_role !== entry.role ||
          (result.user?.app_metadata?.campus_outlet ?? undefined) !== entry.outlet) {
        throw new Error("A provisioned account has incorrect access metadata.");
      }
      console.log(entry.alias + " provider login verified");
    }
    return;
  }

  for (const [entry, user] of matched) {
    if (user && (user.app_metadata?.campus_staff !== managed || user.app_metadata?.campus_role !== entry.role ||
        (user.app_metadata?.campus_outlet ?? undefined) !== entry.outlet || !records[entry.email])) {
      throw new Error("Existing identity conflicts with the provisioning plan for +" + entry.alias + ". No accounts were changed.");
    }
  }
  for (const [entry, user] of matched) {
    if (user) {
      console.log(entry.alias + " already provisioned");
      continue;
    }
    const record = records[entry.email] ??= {
      email: entry.email, name: entry.name, role: entry.role, outlet: entry.outlet,
      temporaryPassword: randomBytes(30).toString("base64url") + "Aa1!",
      access: "The app requires a new password on first use.",
    };
    save();
    await request("admin/users", "POST", {
      email: entry.email, password: record.temporaryPassword, email_confirm: true,
      user_metadata: { name: entry.name },
      app_metadata: { campus_staff: managed, campus_role: entry.role, campus_outlet: entry.outlet },
    });
    console.log(entry.alias + " provisioned");
  }
}
run().catch(error => {
  console.error(error instanceof SyntaxError ? "The credential file is not valid provisioning data." : error.message);
  process.exitCode = 1;
});
