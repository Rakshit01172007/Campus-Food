import { randomBytes, randomUUID, createHmac, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { CATALOG, canDeliver, DEPARTMENTS, distance, EXPENSE_CATEGORIES, ORDER_STEPS, today, type Address, type Mode, type Slot } from "./catalog";
import { billFor, type Actor, type Application, type Bill, type Daily, type Expense, type Intern, type Line, type Membership, type Order, type Poll, type Purchase, type Redemption, type Snapshot } from "./model";

const rid = randomUUID;
const stamp = () => new Date().toISOString();
const validUntil = () => Date.now() + 86_400_000 * 7;
const slots: Slot[] = ["Breakfast", "Lunch", "Dinner"];
const modes: Mode[] = ["Delivery", "Pickup", "Dine-in"];
const fileRoot = process.env.CAMPUS_DEMO_DIR || (process.env.VERCEL ? join(tmpdir(), "campus-demo") : join(process.cwd(), ".campus-demo"));
const file = join(fileRoot, "campus-v1.sqlite");
const admin = "admin";
type Draft = { id: string; user: string; dedupe: string; purchase: Purchase; bill: Bill; lines: Line[]; at: number; payment: Snapshot["payments"]; gateway?: string; completed?: string; paidRef?: string };
type Db = {
  sessions: Record<string, { workspace: string; actor: string | null; until: number }>;
  workspaces: Record<string, Workspace>;
};
type Workspace = {
  outlets: typeof CATALOG; users: Actor[]; orders: Order[]; memberships: Membership[]; polls: Poll[];
  votes: { poll: string; actor: string; option: number }[]; menus: Daily[]; applications: Application[];
  interns: Intern[]; expenses: Expense[]; redemptions: Redemption[]; drafts: Draft[]; partnership: string; seedVersion?: number;
};
export class Problem extends Error {
  constructor(message: string, public status = 400) { super(message); }
}
function requireThat(condition: unknown, message: string, status?: number): asserts condition {
  if (!condition) throw new Problem(message, status);
}
function string(value: unknown, max = 120) {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}
function number(value: unknown, min: number, max: number) {
  const result = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : NaN;
  requireThat(Number.isSafeInteger(result) && result >= min && result <= max, "Enter a valid whole number.");
  return result;
}
const planActive = (m: Membership) => m.expiry > today() && m.status === "Active";
const pollOpen = (p: Poll) => !p.closed && p.confirmed === undefined && Date.parse(p.close) > Date.now();
const seededIntern = (user: string): Intern => ({ user, supervisor: "Chef Meera · demo", stipend: 5000, paid: 0, shift: "Mon–Fri · 2–5 pm", attendance: "Scheduled", hours: 0, feedback: "Complete the kitchen orientation with your supervisor.", reports: [], claims: [], tasks: [
  { id: rid(), title: "Complete food safety orientation", done: false },
  { id: rid(), title: "Check the prep station inventory", done: false },
] });

const weeklyMains: Record<string, Record<Slot, string[]>> = {
  "ghar-ka-swaad": {
    Breakfast: ["poha", "paratha", "poha", "paratha", "poha", "paratha", "poha"],
    Lunch: ["rajma", "chole", "dal-tadka", "paneer", "kadhi", "aloo-gobi", "mix-veg"],
    Dinner: ["aloo-gobi", "kadhi-pakora", "soya-masala", "rajma", "mix-veg", "paneer", "aloo-matar"],
  },
  "fitclub-kitchen": {
    Breakfast: ["oats", "besan-chilla", "egg-wrap", "sprouts-chaat", "oats", "besan-chilla", "egg-wrap"],
    Lunch: ["soya-bowl", "chana", "chicken", "protein-thali", "soya-bowl", "chicken", "chana"],
    Dinner: ["paneer-bowl", "egg-curry", "pulao", "chicken-pepper", "paneer-khichdi", "egg-curry", "paneer-bowl"],
  },
  "campus-brew-cafe": {
    Breakfast: ["brew-poha", "brew-paratha", "brew-eggs", "brew-oats", "brew-poha", "brew-eggs", "brew-paratha"],
    Lunch: ["brew-rice", "sandwich", "burger", "momos", "grilled", "pasta", "brew-rice"],
    Dinner: ["pasta", "grilled", "momos", "brew-rice", "burger", "sandwich", "pasta"],
  },
  "the-hungry-corner": {
    Breakfast: ["corner-poha", "corner-paratha", "corner-eggs", "corner-chai", "corner-poha", "corner-eggs", "corner-paratha"],
    Lunch: ["corner-thali", "noodles", "fried-rice", "paneer-roll", "pizza", "momos", "noodles"],
    Dinner: ["fried-rice", "veg-roll", "pizza", "corner-thali", "noodles", "paneer-roll", "momos"],
  },
  "campus-culinary-cafe": {
    Breakfast: ["poha", "paratha", "campus-eggs", "campus-sprouts", "poha", "campus-eggs", "paratha"],
    Lunch: ["thali", "campus-rajma", "paneer-roll", "maggi", "thali", "campus-rajma", "sandwich"],
    Dinner: ["campus-dal", "paneer-roll", "campus-rajma", "sandwich", "campus-dal", "thali", "maggi"],
  },
};
const seedMenus = (outlets: Workspace["outlets"]): Daily[] => outlets.flatMap(outlet => {
  const rotation = weeklyMains[outlet.id];
  if (!rotation) return [];
  return Array.from({ length: 7 }, (_, day) => (Object.keys(rotation) as Slot[]).map(slot => ({
    outlet: outlet.id, date: today(day), slot, dish: rotation[slot][day], source: "seed" as const,
  }))).flat();
});
const initialPolls = (outlets: Workspace["outlets"]): Poll[] => outlets.flatMap(outlet =>
  (Object.keys(weeklyMains[outlet.id] ?? {}) as Slot[]).map(slot => {
    const options = [...new Set(weeklyMains[outlet.id][slot])].slice(0, 4);
    return { id: rid(), outlet: outlet.id, date: today(1), slot, close: today() + "T23:59:59+05:30", options, counts: options.map(() => 0) };
  }));

function newWorkspace(): Workspace {
  const outlets = structuredClone(CATALOG);
  const users: Actor[] = [
    { id: "student", name: "Ananya Rawat", role: "student", course: "BHM · Hotel Management", verified: true, enrollment: "Verified" },
    { id: "guest-student", name: "Dev Joshi", role: "student", course: "B.Tech", verified: false },
    { id: admin, name: "Campus coordinator", role: "admin" },
    { id: "intern", name: "Kabir Bisht", role: "student", course: "BHM · Hotel Management", verified: true, enrollment: "Verified" },
    ...outlets.map(o => ({ id: "owner:" + o.id, name: o.name + " team", role: "owner" as const, outletId: o.id })),
  ];
  return {
    outlets, users, orders: [], memberships: [], votes: [], redemptions: [], expenses: [], drafts: [], applications: [],
    interns: [seededIntern("intern")], partnership: "Proposed university collaboration", seedVersion: 2,
    menus: seedMenus(outlets), polls: initialPolls(outlets),
  };
}

function upgradeWorkspace(work: Workspace) {
  if ((work.seedVersion ?? 0) >= 2) return;
  const legacySchedules: Record<string, string[][]> = {
    "ghar-ka-swaad": [["poha", "rajma", "aloo-gobi"], ["paratha", "chole", "paneer"], ["poha", "kadhi", "mix-veg"]],
    "fitclub-kitchen": [["oats", "paneer-bowl", "soya-bowl"], ["oats", "chana", "egg-curry"], ["oats", "pulao", "chicken"]],
  };
  const legacySeeds = new Set<string>();
  const confirmedMenus = new Set(work.polls.filter(poll => poll.confirmed !== undefined).map(poll => `${poll.outlet}|${poll.date}|${poll.slot}`));
  for (const [outlet, days] of Object.entries(legacySchedules)) {
    for (let day = 0; day < 7; day++) {
      ["Breakfast", "Lunch", "Dinner"].forEach((slot, index) => legacySeeds.add(`${outlet}|${today(day)}|${slot}|${days[day % days.length][index]}`));
    }
  }
  work.menus = work.menus.filter(menu => !legacySeeds.has(`${menu.outlet}|${menu.date}|${menu.slot}|${menu.dish}`) || confirmedMenus.has(`${menu.outlet}|${menu.date}|${menu.slot}`));
  for (const menu of seedMenus(work.outlets)) {
    if (!work.menus.some(row => row.outlet === menu.outlet && row.date === menu.date && row.slot === menu.slot)) work.menus.push(menu);
  }
  for (const poll of initialPolls(work.outlets)) {
    if (!work.polls.some(row => row.outlet === poll.outlet && row.date === poll.date && row.slot === poll.slot)) work.polls.push(poll);
  }
  for (const outlet of work.outlets) {
    const current = CATALOG.find(item => item.id === outlet.id);
    if (!current) continue;
    const previous = outlet.menu;
    const stored = new Map(previous.map(item => [item.id, item]));
    outlet.menu = current.menu.map(item => ({ ...item, ...(stored.get(item.id) ?? {}), slots: item.slots }));
    outlet.menu.push(...previous.filter(item => !current.menu.some(canonical => canonical.id === item.id)));
  }
  work.seedVersion = 2;
}

const globalQueue = globalThis as typeof globalThis & { campusQueue?: Promise<unknown>; campusDatabase?: DatabaseSync };
function storage() {
  if (!globalQueue.campusDatabase) {
    mkdirSync(fileRoot, { recursive: true });
    const db = new DatabaseSync(file);
    db.exec("PRAGMA busy_timeout=3500; CREATE TABLE IF NOT EXISTS demo_state (id INTEGER PRIMARY KEY, data TEXT NOT NULL);");
    globalQueue.campusDatabase = db;
  }
  return globalQueue.campusDatabase;
}

export function transact<T>(action: (db: Db) => T | Promise<T>): Promise<T> {
  const next = (globalQueue.campusQueue ?? Promise.resolve()).catch(() => undefined).then(async () => {
    const sql = storage();
    sql.exec("BEGIN IMMEDIATE");
    try {
      const row = sql.prepare("SELECT data FROM demo_state WHERE id=1").get();
      const db: Db = row ? JSON.parse(String(row.data)) : { sessions: {}, workspaces: {} };
      const result = await action(db);
      const encoded = JSON.stringify(db);
      if (encoded !== row?.data) sql.prepare("INSERT INTO demo_state(id,data) VALUES(1,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data").run(encoded);
      sql.exec("COMMIT");
      return result;
    } catch (error) {
      sql.exec("ROLLBACK");
      throw error;
    }
  });
  globalQueue.campusQueue = next;
  return next;
}

export function getSession(db: Db, token: string | undefined) {
  const session = token ? db.sessions[token] : undefined;
  if (!session || session.until < Date.now()) return null;
  const work = db.workspaces[session.workspace];
  if (!work) return null;
  const actor = work.users.find(user => user.id === session.actor) ?? null;
  return { session, work, actor };
}

export function initSession(db: Db, token?: string) {
  const existing = getSession(db, token);
  if (existing && token) return { ...existing, token };
  const session = { workspace: rid(), actor: "student", until: validUntil() };
  const next = randomBytes(32).toString("base64url");
  db.sessions[next] = session;
  db.workspaces[session.workspace] = newWorkspace();
  return { ...getSession(db, next)!, token: next };
}

function paymentMode(): Snapshot["payments"] {
  const serverKey = process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
  const browserKey = process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID;
  return serverKey?.startsWith("rzp_test_") && serverKey === browserKey && process.env.RAZORPAY_KEY_SECRET ? "Razorpay test" : "Simulated";
}

export function snapshot(work: Workspace, actor: Actor | null): Snapshot {
  upgradeWorkspace(work);
  const uid = actor?.id;
  const ownOutlet = actor?.role === "owner" ? actor.outletId : undefined;
  const isAdmin = actor?.role === "admin";
  const own = <T extends { user: string; outlet: string }>(row: T) => row.user === uid || row.outlet === ownOutlet;
  const intern = work.interns.find(i => i.user === uid);
  return {
    actor: actor && intern && actor.role === "student" ? { ...actor, role: "intern" } : actor,
    outlets: work.outlets.filter(o => o.active || isAdmin || o.id === ownOutlet),
    orders: work.orders.filter(own),
    memberships: work.memberships.filter(own),
    redemptions: work.redemptions.filter(r => r.user === uid),
    polls: work.polls.filter(p => work.outlets.some(o => o.id === p.outlet && (o.active || o.id === ownOutlet))).map(p => ({
      ...p, myVote: work.votes.find(v => v.poll === p.id && v.actor === uid)?.option,
    })),
    applications: work.applications.filter(a => isAdmin || a.user === uid),
    interns: work.interns.filter(i => isAdmin || i.user === uid),
    expenses: work.expenses.filter(e => e.outlet === ownOutlet),
    menus: work.menus, students: isAdmin ? work.users.filter(u => u.role === "student") : [],
    partnership: work.partnership, payments: paymentMode(),
  };
}

function validateAddress(input: Address | undefined): Address {
  requireThat(input && typeof input.lat === "number" && typeof input.lng === "number" &&
    Number.isFinite(input.lat) && Number.isFinite(input.lng) && Math.abs(input.lat) <= 90 && Math.abs(input.lng) <= 180 &&
    ["demo", "gps", "pin", "google"].includes(input.source) && string(input.label), "Confirm a delivery address and map pin.");
  return { lat: input.lat, lng: input.lng, label: string(input.label), source: input.source };
}

function quote(work: Workspace, actor: Actor, input: Purchase) {
  requireThat(input && typeof input === "object", "Checkout details are missing.");
  const outlet = work.outlets.find(o => o.id === input.outlet && o.active);
  requireThat(outlet, "This outlet is unavailable.");
  requireThat(modes.includes(input.mode) && outlet.modes.includes(input.mode), "Select an available fulfilment mode.");
  const address = input.mode === "Delivery" ? validateAddress(input.address) : undefined;
  if (address) requireThat(canDeliver(outlet, address), "This address is outside the pilot delivery area.");
  const purchase: Purchase = { outlet: outlet.id, mode: input.mode, address, items: [], coupon: string(input.coupon, 24), pickupTime: string(input.pickupTime, 40) };
  let lines: Line[];
  const plan = outlet.plans.find(p => p.id === input.planId);
  if (input.planId) {
    requireThat(plan && actor.verified, "This plan requires a verified campus student.");
    const active = work.memberships.filter(m => m.outlet === outlet.id && m.expiry > today() && m.status !== "Cancelled");
    requireThat(!active.some(m => m.user === actor.id && m.planId === plan.id), "You already have this membership.");
    requireThat(active.length < outlet.capacity, "Membership capacity is full.");
    purchase.planId = plan.id;
    lines = [{ id: plan.id, name: plan.name, price: plan.price, qty: 1 }];
  } else {
    requireThat(Array.isArray(input.items) && input.items.length > 0 && input.items.length <= 30, "Add at least one dish.");
    requireThat(new Set(input.items.map(i => i?.id)).size === input.items.length, "Duplicate cart line.");
    lines = input.items.map(row => {
      const dish = outlet.menu.find(d => d.id === row?.id);
      const qty = number(row?.qty, 1, 12);
      requireThat(dish && dish.stock >= qty, "A dish is unavailable or has insufficient stock.");
      return { id: dish.id, name: dish.name, price: dish.price, qty };
    });
    purchase.items = lines.map(({ id, qty }) => ({ id, qty }));
  }
  return { purchase, lines, bill: billFor(lines.reduce((sum, row) => sum + row.qty * row.price, 0), input.mode, purchase.coupon, !!plan), outlet, plan };
}

async function razorpay(path: string, payload?: object) {
  const encoded = Buffer.from((process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID) + ":" + process.env.RAZORPAY_KEY_SECRET).toString("base64");
  const res = await fetch("https://api.razorpay.com/v1/" + path, { method: payload ? "POST" : "GET",
    body: payload && JSON.stringify(payload), headers: { Authorization: "Basic " + encoded, "Content-Type": "application/json" },
    signal: AbortSignal.timeout(8000) });
  requireThat(res.ok, "Razorpay test service is unavailable. Try again.", 502);
  return res.json();
}

const riders = [
  { name: "Nitin · simulated", lat: 30.2674, lng: 77.9951 },
  { name: "Isha · simulated", lat: 30.2701, lng: 77.9971 },
  { name: "Arun · simulated", lat: 30.2661, lng: 77.9993 },
];

export async function act(ctx: NonNullable<ReturnType<typeof getSession>>, body: Record<string, unknown>) {
  const { work, actor, session } = ctx;
  const type = string(body.action);
  if (type === "signOut") { session.actor = null; return {}; }
  if (type === "scenario") {
    const id = string(body.id);
    requireThat(work.users.some(u => u.id === id), "Unknown demo scenario.");
    session.actor = id;
    return {};
  }
  requireThat(actor, "Choose a demo account first.", 401);
  const uid = actor.id;
  const customer = actor.role === "student";
  const owned = (id: unknown) => {
    requireThat(actor.role === "owner" && actor.outletId === id, "This action belongs to the outlet owner.", 403);
    return work.outlets.find(o => o.id === id)!;
  };
  const staff = () => requireThat(actor.role === "admin", "Admin approval is required.", 403);
  if (type === "enroll") {
    requireThat(customer && !actor.verified, "This student is already verified.", 403);
    const name = string(body.name), course = string(body.course), enrollment = string(body.enrollment);
    requireThat(name && course && enrollment, "Complete all enrollment fields.");
    Object.assign(actor, { name, course, enrollment: "Pending" });
  } else if (type === "studentReview") {
    staff();
    const student = work.users.find(u => u.id === body.id && u.role === "student");
    requireThat(student?.enrollment === "Pending", "This enrollment is not pending.");
    student.verified = body.approved === true;
    student.enrollment = student.verified ? "Verified" : "Rejected";
  } else if (type === "prepare") {
    requireThat(customer, "Use a student account to check out.", 403);
    const dedupe = string(body.key, 80);
    requireThat(dedupe.length >= 12, "Checkout request needs a unique reference.");
    const existing = work.drafts.find(p => p.dedupe === dedupe && p.user === uid);
    if (existing) return { draft: existing };
    const { purchase, bill, lines } = quote(work, actor, body.purchase as Purchase);
    const draft: Draft = { id: rid(), user: uid, dedupe, purchase, bill, lines, at: Date.now(), payment: paymentMode() };
    if (draft.payment === "Razorpay test") {
      const response = await razorpay("orders", { amount: bill.total * 100, currency: "INR", receipt: draft.id });
      requireThat(typeof response.id === "string", "Razorpay did not return an order.", 502);
      draft.gateway = response.id;
    }
    work.drafts.push(draft);
    return { draft };
  } else if (type === "complete") {
    const draft = work.drafts.find(p => p.id === body.id && p.user === uid);
    requireThat(customer && draft, "Checkout session not found.", 404);
    if (draft.completed) return { id: draft.completed };
    requireThat(Date.now() - draft.at < 900_000, "This checkout expired. Review your cart again.");
    const { purchase, bill, lines, outlet, plan } = quote(work, actor, draft.purchase);
    requireThat(JSON.stringify(bill) === JSON.stringify(draft.bill) && JSON.stringify(lines) === JSON.stringify(draft.lines),
      "Items or prices changed. Review your cart again.", 409);
    let reference = "SIM-" + draft.id.slice(0, 8);
    if (draft.gateway) {
      requireThat(paymentMode() === "Razorpay test", "Test payment verification is unavailable.", 503);
      reference = string(body.paymentId, 80);
      const expected = createHmac("sha256", process.env.RAZORPAY_KEY_SECRET!).update(draft.gateway + "|" + reference).digest();
      const signature = Buffer.from(string(body.signature, 64), "hex");
      requireThat(signature.length === expected.length && timingSafeEqual(expected, signature), "Invalid payment signature.", 403);
      const payment = await razorpay("payments/" + encodeURIComponent(reference));
      requireThat(payment.order_id === draft.gateway && payment.amount === bill.total * 100 && payment.currency === "INR" && payment.status === "captured",
        "Payment capture is pending or could not be verified.", 409);
      requireThat(!work.drafts.some(p => p.paidRef === reference), "This payment was already used.", 409);
    }
    const id = rid();
    if (plan) {
      const total = plan.slots.length * plan.days;
      work.memberships.push({ id, user: uid, outlet: outlet.id, planId: plan.id, name: plan.name, mode: purchase.mode, fee: plan.fee,
        slots: plan.slots, total, remaining: total, start: today(), expiry: today(30), status: "Active", reference, paid: bill.total, at: stamp() });
    } else {
      for (const line of lines) outlet.menu.find(d => d.id === line.id)!.stock -= line.qty;
      work.orders.push({ id, user: uid, outlet: outlet.id, lines, mode: purchase.mode, address: purchase.address, pickupTime: purchase.pickupTime,
        at: stamp(), step: 0, bill, reference, payment: draft.payment });
    }
    draft.paidRef = reference;
    draft.completed = id;
    return { id };
  } else if (type === "orderAdvance") {
    const order = work.orders.find(o => o.id === body.id);
    requireThat(order, "Order not found.", 404);
    const outlet = owned(order.outlet);
    requireThat(order.step === body.step && order.step < ORDER_STEPS[order.mode].length - 1, "This order has already moved forward.", 409);
    if (order.mode === "Delivery" && order.step === 2) {
      const available = riders.filter(r => !work.orders.some(o => o.rider === r.name && o.step < 5))
        .sort((a, b) => distance(a, outlet) - distance(b, outlet));
      requireThat(available.length, "All simulated riders are handling active orders.");
      order.rider = available[0].name;
    }
    order.step++;
  } else if (type === "membershipStatus") {
    const m = work.memberships.find(row => row.id === body.id && row.user === uid);
    requireThat(m && m.expiry > today() && m.status !== "Cancelled", "This membership is unavailable.", 404);
    requireThat(body.status === "Active" || body.status === "Paused" || body.status === "Cancelled", "Unknown membership status.");
    m.status = body.status;
  } else if (type === "redeem") {
    const m = work.memberships.find(row => row.id === body.id && row.user === uid);
    requireThat(m && planActive(m) && m.remaining > 0, "An active membership and meal balance are required.");
    const slot = body.slot as Slot;
    requireThat(m.slots.includes(slot), "This meal is not included.");
    const date = today();
    const previous = work.redemptions.find(r => r.membership === m.id && r.slot === slot && r.date === date);
    requireThat(!previous?.used, "Today's meal entitlement has already been redeemed.", 409);
    if (previous && previous.expires > Date.now()) return { redemption: previous };
    const code = randomBytes(4).toString("hex").toUpperCase();
    const redemption = { id: previous?.id ?? rid(), code, user: uid, outlet: m.outlet, membership: m.id, slot, date, expires: Date.now() + 900_000 };
    if (previous) Object.assign(previous, redemption);
    else work.redemptions.push(redemption);
    return { redemption };
  } else if (type === "verifyPin") {
    const outlet = owned(body.outlet);
    const result = work.redemptions.find(r => r.code === string(body.code).toUpperCase() && r.outlet === outlet.id);
    requireThat(result && !result.used && result.expires > Date.now() && result.date === today(), "Code is invalid, expired or already redeemed.", 409);
    const m = work.memberships.find(row => row.id === result.membership);
    requireThat(m && planActive(m) && m.remaining > 0, "No active meal entitlement remains.");
    result.used = true;
    m.remaining--;
  } else if (type === "vote") {
    const poll = work.polls.find(p => p.id === body.id);
    requireThat(poll && pollOpen(poll), "Voting is closed.");
    const outlet = work.outlets.find(item => item.id === poll.outlet);
    const cafeStudent = customer && actor.verified && outlet?.type === "Cafe";
    const mealMember = customer && actor.verified && work.memberships.some(m => m.user === uid && m.outlet === poll.outlet && planActive(m) && m.slots.includes(poll.slot));
    requireThat(cafeStudent || mealMember, "A verified campus student with an eligible meal membership is required.", 403);
    requireThat(!work.votes.some(v => v.poll === poll.id && v.actor === uid), "You already voted.", 409);
    const option = number(body.option, 0, poll.options.length - 1);
    work.votes.push({ poll: poll.id, actor: uid, option });
    poll.counts[option]++;
  } else if (type === "publishPoll") {
    const outlet = owned(body.outlet);
    const slot = body.slot as Slot;
    requireThat(slots.includes(slot), "Choose a valid meal period.");
    const options = Array.isArray(body.options) ? [...new Set(body.options)] as string[] : [];
    requireThat(options.length >= 2 && options.length <= 8 && options.every(id => outlet.menu.some(d => d.id === id && d.slots.includes(slot) && d.group !== "Extras" && d.group !== "Drinks" && d.group !== "Sides")), "Choose two to eight dishes available for this meal period.");
    const date = today(1);
    requireThat(!work.polls.some(p => p.outlet === outlet.id && p.slot === slot && p.date === date && (p.confirmed !== undefined || p.counts.some(Boolean))), "A poll with results already exists for this meal.", 409);
    work.polls = work.polls.filter(p => !(p.outlet === outlet.id && p.slot === slot && p.date === date));
    const time = string(body.close) || "23:59";
    requireThat(/^([01]\d|2[0-3]):[0-5]\d$/.test(time), "Enter a valid closing time in IST.");
    const close = today() + "T" + time + ":59+05:30";
    requireThat(Date.parse(close) > Date.now(), "The closing time must be later today in IST.");
    work.polls.push({ id: rid(), outlet: outlet.id, slot, date, close, options, counts: options.map(() => 0) });
  } else if (type === "closePoll" || type === "confirmPoll") {
    const p = work.polls.find(poll => poll.id === body.id);
    requireThat(p, "Poll not found.", 404);
    owned(p.outlet);
    requireThat(p.confirmed === undefined, "This result was already confirmed.", 409);
    if (type === "closePoll") p.closed = true;
    else {
      requireThat(!pollOpen(p), "Close the poll before confirming.");
      const option = number(body.option, 0, p.options.length - 1);
      requireThat(p.counts[option] === Math.max(...p.counts), "Select a top-voted or tied dish.");
      p.confirmed = option;
      saveMenu(work, { outlet: p.outlet, slot: p.slot, date: p.date, dish: p.options[option], source: "poll" });
    }
  } else if (type === "menu") {
    const outlet = owned(body.outlet);
    const slot = body.slot as Slot;
    const dish = string(body.dish);
    const date = body.tomorrow === true ? today(1) : today();
    requireThat(slots.includes(slot) && outlet.menu.some(d => d.id === dish && d.slots.includes(slot)), "Select a dish available for this meal period.");
    requireThat(!work.polls.some(p => p.outlet === outlet.id && p.slot === slot && p.date === date && p.confirmed !== undefined), "This menu was finalized by a student poll.");
    saveMenu(work, { outlet: outlet.id, date, slot, dish, source: "owner" });
  } else if (type === "dish" || type === "plan" || type === "capacity") {
    const outlet = owned(body.outlet);
    if (type === "capacity") outlet.capacity = number(body.capacity, 1, 500);
    else if (type === "plan") {
      const plan = outlet.plans.find(p => p.id === body.id);
      requireThat(plan, "Plan not found.", 404);
      plan.price = number(body.price, 1, 50_000);
    } else {
      const dish = outlet.menu.find(d => d.id === body.id);
      requireThat(dish, "Dish not found.", 404);
      Object.assign(dish, { price: number(body.price, 1, 10000), stock: number(body.stock, 0, 1000) });
    }
  } else if (type === "expense") {
    const outlet = owned(body.outlet);
    const category = string(body.category);
    requireThat(EXPENSE_CATEGORIES.includes(category), "Choose an expense category.");
    const note = string(body.note, 240);
    requireThat(note, "Add an expense description.");
    work.expenses.push({ id: rid(), outlet: outlet.id, date: today(), category, note, amount: number(body.amount, 1, 1_000_000) });
  } else if (type === "apply") {
    requireThat(customer && actor.verified && /hotel management|bhm/i.test(actor.course ?? ""), "Only verified Hotel Management students can apply.", 403);
    requireThat(!work.interns.some(i => i.user === uid) && !work.applications.some(a => a.user === uid && a.status !== "Rejected"), "An active application or internship already exists.", 409);
    const application: Application = { id: rid(), user: uid, course: actor.course!, status: "Submitted", name: string(body.name),
      email: string(body.email), enrollment: string(body.enrollment), year: string(body.year), department: string(body.department),
      availability: string(body.availability), motivation: string(body.motivation, 800), contact: string(body.contact) };
    requireThat(application.name && /@(?:[a-z0-9-]+\.)*geu\.ac\.in$/i.test(application.email) && application.enrollment &&
      application.year && application.availability && application.motivation && DEPARTMENTS.includes(application.department), "Enter your Graphic Era email and all required application details.");
    work.applications.push(application);
  } else if (type === "applicationReview") {
    staff();
    const application = work.applications.find(a => a.id === body.id);
    requireThat(application, "Application not found.", 404);
    const status = body.status as Application["status"];
    const options: Partial<Record<Application["status"], Application["status"][]>> = {
      Submitted: ["Under review", "Approved", "Rejected"], "Under review": ["Approved", "Rejected"], Approved: ["Enrolled"],
    };
    requireThat(options[application.status]?.includes(status), "Invalid application transition.");
    const student = work.users.find(u => u.id === application.user);
    requireThat(status === "Rejected" || student?.verified && /hotel management|bhm/i.test(student.course ?? ""), "Student eligibility needs verification.");
    application.status = status;
    if (status === "Approved") work.interns.push(seededIntern(application.user));
  } else if (type === "internTask" || type === "internClaim" || type === "internReport") {
    const i = work.interns.find(intern => intern.user === uid);
    requireThat(i, "An approved internship is required.", 403);
    if (type === "internTask") {
      const task = i.tasks.find(t => t.id === body.id);
      requireThat(task, "This task is not assigned to you.", 404);
      task.done = true;
    } else {
      const note = string(body.note, 800);
      requireThat(note, "Enter a description.");
      if (type === "internReport") i.reports.push({ text: note, at: stamp() });
      else i.claims.push({ id: rid(), note, amount: number(body.amount, 1, 10000), status: "Pending" });
    }
  } else if (type === "internOversight") {
    staff();
    const intern = work.interns.find(i => i.user === body.id);
    requireThat(intern, "Internship not found.", 404);
    if (body.claim) {
      const claim = intern.claims.find(c => c.id === body.claim && c.status === "Pending");
      requireThat(claim, "Claim is not pending.", 409);
      claim.status = body.approved === true ? "Approved" : "Rejected";
    } else {
      const stipend = number(body.stipend, 0, 100_000);
      Object.assign(intern, { stipend, paid: number(body.paid, 0, stipend), hours: number(body.hours, 0, 400),
        shift: string(body.shift), attendance: string(body.attendance), feedback: string(body.feedback, 300) });
    }
  } else if (type === "outletReview") {
    staff();
    const outlet = work.outlets.find(o => o.id === body.id);
    requireThat(outlet, "Outlet not found.", 404);
    outlet.active = body.active === true;
  } else if (type === "partnership") {
    staff();
    const note = string(body.note, 240);
    requireThat(note, "Add a partnership status.");
    work.partnership = note;
  } else throw new Problem("Unknown action.", 404);
  return {};
}

function saveMenu(work: Workspace, menu: Daily) {
  work.menus = work.menus.filter(m => m.outlet !== menu.outlet || m.date !== menu.date || m.slot !== menu.slot);
  work.menus.push(menu);
}
