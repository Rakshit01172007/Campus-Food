import { randomBytes, randomUUID, createHash, createHmac, timingSafeEqual } from "node:crypto";
import { mkdirSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { ASSETS, CATALOG, canDeliver, canOrderDish, DEPARTMENTS, dishPrice, distance, EXPENSE_CATEGORIES, money, ORDER_STEPS, today, type Address, type Dish, type MealCategory, type Mode, type Plan, type Slot } from "./catalog";
import { billFor, type Actor, type Application, type AuditEntry, type Bill, type Campaign, type Daily, type Expense, type Intern, type Line, type Membership, type Order, type PartnershipRecord, type PaymentReview, type Poll, type Purchase, type Redemption, type RewardUse, type Snapshot, type SupportTicket } from "./model";
import { authConfigured, demoMode, loadVerifiedUsers, type SupabaseUser } from "./supabase-auth";
import type { MailEvent } from "./campus-mail";
import { hostedStorage, hostedTransaction } from "./campus-store";
import { optimizeMenuImage, saveMenuImage } from "./menu-images";
import { quoteDelivery } from "./delivery-routes";
import type { DeliveryEstimate } from "./catalog";

const rid = randomUUID;
const stamp = () => new Date().toISOString();
const validUntil = () => Date.now() + 86_400_000 * 7;
const slots: Slot[] = ["Breakfast", "Lunch", "Dinner"];
const modes: Mode[] = ["Delivery", "Pickup", "Dine-in"];
const fileRoot = process.env.CAMPUS_DATA_DIR || process.env.CAMPUS_DEMO_DIR || (process.env.VERCEL ? join(tmpdir(), "campus-demo") : join(process.cwd(), ".campus-demo"));
const file = join(fileRoot, "campus-v1.sqlite");
const admin = "admin";
type Draft = { id: string; user: string; dedupe: string; purchase: Purchase; bill: Bill; lines: Line[]; at: number; payment: Order["payment"]; gateway?: string; completed?: string; paidRef?: string; rewardCost?: number;
  fingerprint?: string; planTerms?: Plan; superseded?: boolean };
type Db = {
  sessions: Record<string, { workspace: string; actor: string | null; until: number }>;
  workspaces: Record<string, Workspace>;
};
type Workspace = {
  outlets: typeof CATALOG; users: Actor[]; orders: Order[]; memberships: Membership[]; polls: Poll[];
  votes: { poll: string; actor: string; option: number }[]; menus: Daily[]; applications: Application[];
  interns: Intern[]; expenses: Expense[]; redemptions: Redemption[]; drafts: Draft[]; partnership: string; seedVersion?: number;
  campaigns?: Campaign[]; rewardUses?: RewardUse[];
  events?: MailEvent[];
  audit?: AuditEntry[]; support?: SupportTicket[]; paymentReviews?: PaymentReview[]; partnershipRecord?: PartnershipRecord;
  staffRotated?: string[]; accessOverrides?: Record<string, { role: "student" | "owner"; outletId?: string }>;
  rotations?: Record<string, Partial<Record<Slot, string[]>>>;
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
const quoteLifetime = 900_000;
const validDate = (value: string) => /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const eligibleReward = (campaign: Campaign, actor: Actor, date = today()) =>
  actor.role === "student" && actor.verified && campaign.enabled && date >= campaign.starts && date <= campaign.ends &&
  (campaign.audience === "Campus" || actor.birthday?.slice(5) === date.slice(5));

function notify(work: Workspace, user: string, id: string, title: string, message: string) {
  const events = work.events ??= [];
  if (events.some(event => event.id === id)) return;
  events.push({ id, user, title, message, at: stamp(), status: "pending" });
}

function notifyRewards(work: Workspace, actor: Actor) {
  for (const campaign of (work.campaigns ?? [])) {
    if (eligibleReward(campaign, actor) && !work.rewardUses?.some(use => use.campaign === campaign.id && use.user === actor.id)) {
      notify(work, actor.id, `reward:${campaign.id}:${actor.id}`, campaign.audience === "Birthday" ? "Your Campus Food birthday reward" : "A new Campus Food reward",
        `${campaign.name} is available in your Campus Food account. Check your rewards for offer and expiry details.`);
    }
  }
}

export function takeCampusMail(db: Db) {
  const work = registeredWorkspace(db);
  rollSchedule(work);
  for (const m of work.memberships) {
    if (m.expiry > today() && m.expiry <= today(3) && m.status !== "Cancelled") {
      notify(work, m.user, "expiry:" + m.id, "Your meal plan expires soon",
        `${m.name} expires on ${m.expiry}. Check your remaining meals and available plans in Campus Food.`);
    }
  }
  for (const actor of work.users) notifyRewards(work, actor);
  return (work.events ?? []).filter(event => event.status === "pending").slice(0, 10).flatMap(event => {
    const email = work.users.find(actor => actor.id === event.user)?.email;
    if (!email) return [];
    event.status = "dispatching";
    return [{ event, email }];
  });
}

export function recordCampusMail(db: Db, id: string, sent: boolean) {
  const event = registeredWorkspace(db).events?.find(row => row.id === id);
  if (event?.status === "dispatching") event.status = sent ? "sent" : "failed";
}
const pollOpen = (p: Poll) => !p.closed && p.confirmed === undefined && Date.parse(p.close) > Date.now();
const seededIntern = (user: string): Intern => ({ user, supervisor: "Chef Meera · demo", stipend: 5000, paid: 0, shift: "Mon–Fri · 2–5 pm", attendance: "Scheduled", hours: 0, feedback: "Complete the kitchen orientation with your supervisor.", reports: [], claims: [], tasks: [
  { id: rid(), title: "Complete food safety orientation", done: false },
  { id: rid(), title: "Check the prep station inventory", done: false },
] });

const weeklyMains: Record<string, Record<Slot, string[]>> = {
  "ghar-ka-swaad": {
    Breakfast: ["poha", "paratha", "upma", "idli", "ajwain-chilla", "vada", "daliya"],
    Lunch: ["rajma", "chole", "dal-tadka", "paneer", "kadhi", "aloo-gobi", "mix-veg"],
    Dinner: ["aloo-gobi", "kadhi-pakora", "soya-masala", "rajma", "mix-veg", "paneer", "aloo-matar"],
  },
  "fitclub-kitchen": {
    Breakfast: ["oats", "besan-chilla", "egg-wrap", "sprouts-chaat", "moong-dosa", "banana-oats", "bhurji"],
    Lunch: ["soya-bowl", "chana", "chicken", "protein-thali", "rajma-quinoa", "fit-dal-rice", "fit-chole"],
    Dinner: ["paneer-bowl", "egg-curry", "pulao", "chicken-pepper", "paneer-khichdi", "tikka-roti", "fit-soya-masala"],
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
    Dinner: ["campus-dal", "paneer-roll", "sandwich", "maggi", "campus-dal", "paneer-roll", "sandwich"],
  },
};
const rotationDay = (date: string) => Math.floor(Date.parse(date) / 86_400_000);
const seedMenus = (outlets: Workspace["outlets"], overrides?: Workspace["rotations"]): Daily[] => outlets.flatMap(outlet => {
  const rotation = weeklyMains[outlet.id];
  if (!rotation) return [];
  return Array.from({ length: 7 }, (_, day) => (Object.keys(rotation) as Slot[]).map(slot => ({
    outlet: outlet.id, date: today(day), slot, dish: (overrides?.[outlet.id]?.[slot] ?? rotation[slot])[rotationDay(today(day)) % 7], source: "seed" as const,
  }))).flat();
});
const initialPolls = (outlets: Workspace["outlets"]): Poll[] => outlets.flatMap(outlet =>
  (Object.keys(weeklyMains[outlet.id] ?? {}) as Slot[]).map(slot => {
    const pool = [...new Set(weeklyMains[outlet.id][slot])];
    const start = rotationDay(today(1)) % pool.length;
    const options = Array.from({ length: Math.min(3, pool.length) }, (_, index) => pool[(start + index) % pool.length]);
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
    interns: [seededIntern("intern")], partnership: "Proposed university collaboration", seedVersion: 4,
    menus: seedMenus(outlets), polls: initialPolls(outlets),
  };
}

function rollSchedule(work: Workspace) {
  work.menus = work.menus.filter(menu => menu.source !== "seed" || menu.date >= today());
  for (const menu of seedMenus(work.outlets, work.rotations)) {
    if (!work.menus.some(row => row.outlet === menu.outlet && row.date === menu.date && row.slot === menu.slot)) work.menus.push(menu);
  }
  for (const poll of initialPolls(work.outlets)) {
    if (!work.polls.some(row => row.outlet === poll.outlet && row.date === poll.date && row.slot === poll.slot)) work.polls.push(poll);
  }
}

function upgradeWorkspace(work: Workspace) {
  if ((work.seedVersion ?? 0) >= 4) return;
  // Refresh generated schedules, while preserving owner edits and poll results.
  // Older generated rows did not consistently record their source, so replace
  // unmarked future rows as part of this one-time data migration too.
  work.menus = work.menus.filter(menu => menu.date < today() || menu.source === "owner" || menu.source === "poll");
  work.polls = work.polls.filter(poll => poll.date <= today() || poll.confirmed !== undefined || poll.closed || poll.counts.some(Boolean));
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
    outlet.menu = current.menu.map(item => {
      const existing = stored.get(item.id);
      return existing ? { ...item, price: existing.price, stock: existing.stock } : item;
    });
    outlet.menu.push(...previous.filter(item => !current.menu.some(canonical => canonical.id === item.id)));
  }
  work.seedVersion = 4;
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
  if (!demoMode() && hostedStorage()) return hostedTransaction(action);
  if (process.env.VERCEL) return Promise.reject(new Error("Persistent Campus storage is missing."));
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
  const session = token ? db.sessions[sessionKey(token)] : undefined;
  if (!session || session.until < Date.now()) return null;
  if (!demoMode() && session.workspace !== "registered") return null;
  const work = db.workspaces[session.workspace];
  if (!work) return null;
  const actor = work.users.find(user => user.id === session.actor) ?? null;
  return { session, work, actor };
}

export function initSession(db: Db, token?: string) {
  const existing = getSession(db, token);
  if (existing && token) return { ...existing, token };
  if (!demoMode()) return { work: registeredWorkspace(db), actor: null, token: undefined };
  const session = { workspace: rid(), actor: "student", until: validUntil() };
  const next = randomBytes(32).toString("base64url");
  db.sessions[next] = session;
  db.workspaces[session.workspace] = newWorkspace();
  return { ...getSession(db, next)!, token: next };
}

function sessionKey(token: string) {
  return demoMode() ? token : createHash("sha256").update(token).digest("hex");
}

function registeredWorkspace(db: Db) {
  if (!db.workspaces.registered) {
    db.workspaces.registered = { ...newWorkspace(), users: [], interns: [] };
  }
  return db.workspaces.registered;
}

export function revokeSession(db: Db, token?: string, userId?: string) {
  if (token) delete db.sessions[sessionKey(token)];
  if (userId) {
    for (const [key, session] of Object.entries(db.sessions)) {
      if (session.workspace === "registered" && session.actor === userId) delete db.sessions[key];
    }
  }
}

export function registeredAccount(db: Db, user: SupabaseUser) {
  const work = registeredWorkspace(db);
  const actor = syncVerifiedAccount(work, user);
  const staffSetup = user.app_metadata?.campus_staff === "campusfood-managed-v1" && !(work.staffRotated ?? []).includes(user.id);
  return { work, actor, staffSetup };
}

function syncVerifiedAccount(work: Workspace, user: SupabaseUser) {
  const adminIds = (process.env.CAMPUS_ADMIN_USER_IDS || "").split(",").map(id => id.trim()).filter(Boolean);
  let actor = work.users.find(row => row.id === user.id);
  if (!actor) {
    const name = string(user.user_metadata?.name, 100) || user.email?.split("@")[0] || "Campus member";
    actor = { id: user.id, name, role: "student", registeredAt: user.created_at ?? stamp() };
    work.users.push(actor);
    notify(work, actor.id, "welcome:" + actor.id, "Welcome to Campus Food", `Hi ${name}, your email is verified. You can now browse outlets around Graphic Era and manage your account.`);
  }
  actor.email = user.email;
  actor.registeredAt ??= user.created_at;
  const staff = user.app_metadata?.campus_staff === "campusfood-managed-v1";
  const role = staff ? user.app_metadata?.campus_role : null;
  const outlet = staff ? work.outlets.find(row => row.id === user.app_metadata?.campus_outlet) : undefined;
  const previousAccess = work.accessOverrides?.[user.id];
  if (role === "admin" || adminIds.includes(user.id)) actor.role = "admin";
  else if (previousAccess) Object.assign(actor, previousAccess);
  else if (role === "owner" && outlet) {
    const conflict = work.users.some(other => other.id !== actor.id && other.role === "owner" && other.outletId === outlet.id);
    requireThat(!conflict, "This outlet already has an assigned owner. Contact the project administrator.", 409);
    Object.assign(actor, { role: "owner", outletId: outlet.id });
  } else if (role === "intern" && outlet?.id === "campus-culinary-cafe") {
    Object.assign(actor, { role: "intern", outletId: outlet.id });
    if (!work.interns.some(row => row.user === user.id)) work.interns.push({
      user: user.id, supervisor: "Campus Culinary Cafe", stipend: 0, paid: 0, shift: "Awaiting assignment",
      attendance: "Awaiting first shift", hours: 0, feedback: "", tasks: [], reports: [], claims: [],
    });
  } else if (actor.role === "admin") actor.role = "student";
  return actor;
}

export function finishStaffSetup(db: Db, userId: string) {
  const rotated = registeredWorkspace(db).staffRotated ??= [];
  if (!rotated.includes(userId)) rotated.push(userId);
  revokeSession(db, undefined, userId);
}

export function accountSnapshot(ctx: ReturnType<typeof registeredAccount>) {
  requireThat(!ctx.actor.suspended, "This CampusFood account is suspended. Contact campus support.", 403);
  return { ...snapshot(ctx.work, ctx.staffSetup ? null : ctx.actor), staffSetup: ctx.staffSetup };
}

const razorpayKey = () => (process.env.RAZORPAY_KEY_ID || process.env.NEXT_PUBLIC_RAZORPAY_KEY_ID)?.trim();
const razorpaySecret = () => process.env.RAZORPAY_KEY_SECRET?.trim();
const testPairConfigured = () => /^rzp_test_[a-zA-Z0-9]+$/.test(razorpayKey() ?? "") && !!razorpaySecret();

function paymentMode(): Snapshot["payments"] {
  if (demoMode() && process.env.CAMPUS_PAYMENT_MODE !== "razorpay_test") return "Simulated";
  return testPairConfigured() ? "Razorpay test" : "Unavailable";
}

export function snapshot(work: Workspace, actor: Actor | null): Snapshot {
  upgradeWorkspace(work);
  rollSchedule(work);
  const uid = actor?.id;
  const ownOutlet = actor?.role === "owner" ? actor.outletId : undefined;
  const isAdmin = actor?.role === "admin";
  const own = <T extends { user: string; outlet: string }>(row: T) => isAdmin || (ownOutlet ? row.outlet === ownOutlet : row.user === uid);
  const intern = work.interns.find(i => i.user === uid);
  if (actor) notifyRewards(work, actor);
  const rewards = actor ? (work.campaigns ?? []).flatMap(campaign => {
    const redeemed = work.rewardUses?.find(use => use.user === uid && use.campaign === campaign.id);
    if (!redeemed && !eligibleReward(campaign, actor)) return [];
    const dishName = work.outlets.find(o => o.id === campaign.outlet)?.menu.find(d => d.id === campaign.dish)?.name;
    return [{ ...campaign, redeemed, dishName }];
  }) : [];
  return {
    actor: actor && intern && actor.role === "student" ? { ...actor, role: "intern" } : actor,
    outlets: work.outlets.filter(o => o.active || isAdmin || o.id === ownOutlet)
      .map(o => o.id === ownOutlet || isAdmin ? o : { ...o, menu: o.menu.filter(dish => !dish.archived) }),
    orders: work.orders.filter(own),
    memberships: work.memberships.filter(own),
    redemptions: work.redemptions.filter(r => r.user === uid),
    polls: work.polls.filter(p => work.outlets.some(o => o.id === p.outlet && (o.active || o.id === ownOutlet))).map(p => ({
      ...p, myVote: work.votes.find(v => v.poll === p.id && v.actor === uid)?.option,
    })),
    applications: work.applications.filter(a => isAdmin || a.user === uid),
    interns: work.interns.filter(i => isAdmin || ownOutlet === "campus-culinary-cafe" || i.user === uid)
      .map(i => ({ ...i, name: work.users.find(u => u.id === i.user)?.name })),
    expenses: work.expenses.filter(e => isAdmin || e.outlet === ownOutlet),
    menus: work.menus.filter(m => isAdmin || work.outlets.some(o => o.id === m.outlet && (o.active || o.id === ownOutlet))),
    students: isAdmin ? work.users.filter(u => u.role === "student").map(u => ({ ...u, birthday: undefined })) : [],
    accounts: isAdmin ? work.users.map(u => ({ ...u, role: work.interns.some(i => i.user === u.id) && u.role === "student" ? "intern" : u.role, birthday: undefined })) : [],
    audit: isAdmin ? (work.audit ?? []).slice(-200).reverse() : [],
    support: (work.support ?? []).filter(ticket => isAdmin || ticket.user === uid),
    feedback: ownOutlet ? (work.support ?? []).filter(ticket => ticket.outlet === ownOutlet && ticket.rating).map(({ id, order, message, at, rating }) => ({ id, order, message, at, rating })) : [],
    paymentReviews: isAdmin ? work.paymentReviews : undefined,
    partnershipRecord: isAdmin ? work.partnershipRecord : undefined,
    pendingPayments: uid ? work.drafts.filter(d => d.user === uid && d.payment === "Razorpay test" && d.gateway && !d.completed)
      .slice(-10).reverse().map(d => ({ id: d.id, outlet: d.purchase.outlet, total: d.bill.total, plan: !!d.purchase.planId, at: new Date(d.at).toISOString() })) : [],
    partnership: work.partnership, payments: paymentMode(), demo: demoMode(), authReady: authConfigured(),
    partnerRequests: isAdmin ? work.users.filter(u => u.partnerRequest).map(({ id, name, email, partnerRequest }) => ({ id, name, email, partnerRequest })) : [],
    rewards, campaigns: isAdmin ? (work.campaigns ?? []).map(c => {
      const uses = (work.rewardUses ?? []).filter(use => use.campaign === c.id);
      return { ...c, spent: uses.reduce((sum, use) => sum + use.amount, 0), redemptions: uses.length };
    }) : [],
    notifications: (work.events ?? []).filter(event => event.user === uid).slice(-20).reverse().map(({ id, title, message, at }) => ({ id, title, message, at })),
  };
}

function validateAddress(input: Address | undefined): Address {
  requireThat(input && typeof input.lat === "number" && typeof input.lng === "number" &&
    Number.isFinite(input.lat) && Number.isFinite(input.lng) && Math.abs(input.lat) <= 90 && Math.abs(input.lng) <= 180 &&
    ["demo", "gps", "pin", "google"].includes(input.source) && string(input.label), "Confirm a delivery address and map pin.");
  return { lat: input.lat, lng: input.lng, label: string(input.label), source: input.source };
}

function quote(work: Workspace, actor: Actor, input: Purchase, draftId?: string, delivery?: DeliveryEstimate) {
  requireThat(input && typeof input === "object", "Checkout details are missing.");
  const outlet = work.outlets.find(o => o.id === input.outlet && o.active);
  requireThat(outlet, "This outlet is unavailable.");
  requireThat(modes.includes(input.mode) && outlet.modes.includes(input.mode), "Select an available fulfilment mode.");
  const address = input.mode === "Delivery" ? validateAddress(input.address) : undefined;
  if (address) requireThat(canDeliver(outlet, address), "This address is outside the pilot delivery area.");
  const purchase: Purchase = { outlet: outlet.id, mode: input.mode, address, items: [], coupon: string(input.coupon, 24), pickupTime: string(input.pickupTime, 40) };
  const holds = work.drafts.filter(d => d.id !== draftId && !d.completed && !d.superseded &&
    d.payment === "Razorpay test" && d.purchase.outlet === outlet.id && Date.now() - d.at < quoteLifetime);
  const reserved = (id: string) => holds.filter(row => !row.purchase.planId)
    .reduce((sum, row) => sum + row.lines.filter(line => line.id === id).reduce((total, line) => total + line.qty, 0), 0);
  let lines: Line[];
  const plan = outlet.plans.find(p => p.id === input.planId);
  if (input.planId) {
    requireThat(plan && actor.verified, "This plan requires a verified campus student.");
    const active = work.memberships.filter(m => m.outlet === outlet.id && m.expiry > today() && m.status !== "Cancelled");
    requireThat(!active.some(m => m.user === actor.id && m.planId === plan.id), "You already have this membership.");
    requireThat(!holds.some(d => d.user === actor.id && d.purchase.planId === plan.id), "This membership already has an open payment.", 409);
    requireThat(active.length + holds.filter(d => d.purchase.planId).length < outlet.capacity, "Membership capacity is full.");
    purchase.planId = plan.id;
    lines = [{ id: plan.id, name: plan.name, price: plan.price, qty: 1 }];
  } else {
    requireThat(Array.isArray(input.items) && input.items.length > 0 && input.items.length <= 30, "Add at least one dish.");
    requireThat(new Set(input.items.map(i => i?.id)).size === input.items.length, "Duplicate cart line.");
    lines = input.items.map(row => {
      const dish = outlet.menu.find(d => d.id === row?.id);
      const qty = number(row?.qty, 1, 12);
      requireThat(dish && canOrderDish(dish) && dish.stock - reserved(dish.id) >= qty, "A dish is unavailable or has insufficient stock.");
      return { id: dish.id, name: dish.name, price: dishPrice(dish), qty };
    });
    purchase.items = lines.map(({ id, qty }) => ({ id, qty }));
  }
  const subtotal = lines.reduce((sum, row) => sum + row.qty * row.price, 0);
  let discount: number | undefined;
  let rewardCost: number | undefined;
  if (input.reward) {
    const campaign = work.campaigns?.find(c => c.id === input.reward);
    requireThat(campaign && !plan && !purchase.coupon && eligibleReward(campaign, actor) && (!campaign.outlet || campaign.outlet === outlet.id) && subtotal >= campaign.minimum, "This reward is unavailable for the selected order.");
    requireThat(!work.rewardUses?.some(use => use.campaign === campaign.id && use.user === actor.id), "This reward was already redeemed.", 409);
    const held = work.drafts.filter(d => d.id !== draftId && !d.completed && !d.superseded && d.purchase.reward === campaign.id && Date.now() - d.at < quoteLifetime);
    requireThat(!held.some(d => d.user === actor.id), "This reward is already held by an open checkout. Finish that checkout or wait for it to expire.", 409);
    let addOn: Line | undefined;
    if (campaign.offer === "Add-on") {
      const item = outlet.menu.find(d => d.id === campaign.dish);
      const ordered = lines.find(row => row.id === item?.id)?.qty ?? 0;
      requireThat(item && canOrderDish(item) && item.stock - reserved(item.id) > ordered, "The complimentary item is unavailable.");
      addOn = { id: item.id, name: item.name + " (complimentary)", qty: 1, price: 0 };
      rewardCost = campaign.amount;
      discount = 0;
    } else {
      discount = Math.min(campaign.amount, subtotal - 1);
      requireThat(discount > 0, "The order total is too low for this reward.");
      rewardCost = discount;
    }
    const spent = (work.rewardUses ?? []).filter(use => use.campaign === campaign.id).reduce((sum, use) => sum + use.amount, 0);
    requireThat(spent + held.reduce((sum, row) => sum + (row.rewardCost ?? 0), 0) + rewardCost <= campaign.budget, "The campaign budget has been reached.", 409);
    if (addOn) lines.push(addOn);
    purchase.reward = campaign.id;
  }
  return { purchase, lines, bill: billFor(subtotal, input.mode, purchase.coupon, !!plan, discount, delivery,
    plan ? plan.days * plan.slots.length : 1), outlet, plan, rewardCost };
}

async function razorpay(path: string, payload?: object) {
  requireThat(testPairConfigured(), "Razorpay Test Mode credentials are not configured.", 503);
  const encoded = Buffer.from(razorpayKey() + ":" + razorpaySecret()).toString("base64");
  let res: Response;
  try {
    res = await fetch("https://api.razorpay.com/v1/" + path, { method: payload ? "POST" : "GET",
      body: payload && JSON.stringify(payload), headers: { Authorization: "Basic " + encoded, "Content-Type": "application/json" },
      signal: AbortSignal.timeout(8000), cache: "no-store" });
  } catch {
    throw new Problem("Razorpay Test Mode could not be reached. Try again.", 502);
  }
  requireThat(res.status !== 401 && res.status !== 403, "Razorpay rejected the Test Mode credentials. Contact the campus team.", 503);
  requireThat(res.ok, "Razorpay could not complete this request. Check the payment status before retrying.", 502);
  return res.json();
}

type ProviderPayment = { id: string; order_id: string; amount: number; currency: string; status: string; amount_refunded: number };

function amountInPaise(draft: Draft) { return Math.round(draft.bill.total * 100); }

function checkoutDraft(draft: Draft) {
  return { id: draft.id, bill: draft.bill, payment: draft.payment, gateway: draft.gateway, completed: draft.completed,
    key: draft.payment === "Razorpay test" ? razorpayKey() : undefined };
}

async function openGatewayOrder(draft: Draft) {
  // If the prior response was lost, look up the saved receipt before creating an order.
  const lookup = await razorpay("orders?count=10&receipt=" + encodeURIComponent(draft.id)) as {
    items: { id: string; amount: number; currency: string; receipt: string }[];
  };
  const order = lookup.items.find(row => row.receipt === draft.id) ?? await razorpay("orders", {
    amount: amountInPaise(draft), currency: "INR", receipt: draft.id, partial_payment: false,
  });
  requireThat(/^order_[a-zA-Z0-9]+$/.test(order.id) && order.amount === amountInPaise(draft) &&
    order.currency === "INR" && order.receipt === draft.id, "Razorpay returned an invalid order.", 502);
  draft.gateway = order.id;
}

function verifyCallback(draft: Draft, body: Record<string, unknown>) {
  const reference = string(body.paymentId, 80);
  requireThat(/^pay_[a-zA-Z0-9]+$/.test(reference) && body.orderId === draft.gateway &&
    typeof body.signature === "string" && /^[a-f0-9]{64}$/i.test(body.signature), "Invalid payment confirmation.", 403);
  const expected = createHmac("sha256", razorpaySecret()!).update(draft.gateway + "|" + reference).digest();
  requireThat(timingSafeEqual(expected, Buffer.from(body.signature, "hex")), "Invalid payment signature.", 403);
  return reference;
}

async function findProviderPayment(draft: Draft, reference?: string) {
  const matches = (payment: ProviderPayment) => payment.order_id === draft.gateway && payment.amount === amountInPaise(draft) && payment.currency === "INR";
  const list: ProviderPayment[] = reference
    ? [await razorpay("payments/" + encodeURIComponent(reference))]
    : (await razorpay("orders/" + draft.gateway + "/payments")).items;
  requireThat(!reference || list[0]?.id === reference && matches(list[0]), "The payment does not match the checkout.", 409);
  const captured = list.find(payment => matches(payment) && payment.status === "captured" && payment.amount_refunded === 0);
  if (captured) return { payment: captured };
  const authorized = list.find(payment => matches(payment) && payment.status === "authorized");
  if (authorized) {
    // Some Test Mode accounts are set to manual capture.
    let capturedPayment: ProviderPayment;
    try {
      capturedPayment = await razorpay("payments/" + authorized.id + "/capture", { amount: amountInPaise(draft), currency: "INR" });
    } catch (reason) {
      capturedPayment = await razorpay("payments/" + authorized.id);
      if (capturedPayment.status === "authorized") throw reason;
    }
    if (matches(capturedPayment) && capturedPayment.id === authorized.id && capturedPayment.status === "captured" &&
      capturedPayment.amount_refunded === 0) return { payment: capturedPayment };
  }
  return { pending: !!authorized || list.some(p => p.status === "created"), failed: list.some(p => p.status === "failed"),
    refunded: list.some(p => p.status === "refunded" || p.amount_refunded > 0) };
}

function completePurchase(work: Workspace, draft: Draft, reference: string) {
  if (draft.completed) return;
  requireThat(!work.drafts.some(row => row.paidRef === reference), "This payment was already used.", 409);
  const { purchase, bill, lines, rewardCost, user } = draft;
  const outlet = work.outlets.find(row => row.id === purchase.outlet);
  const plan = draft.planTerms ?? outlet?.plans.find(row => row.id === purchase.planId);
  const id = rid();
  if (purchase.planId) {
    requireThat(plan, "The paid membership needs campus support to restore its plan details.", 409);
    const total = plan.slots.length * plan.days;
    work.memberships.push({ id, user, outlet: purchase.outlet, planId: plan.id, name: plan.name, mode: purchase.mode, fee: bill.deliveryEstimate?.fee ?? 0,
      slots: plan.slots, total, remaining: total, start: today(), expiry: today(30), status: "Active", reference, paid: bill.total,
      deliveryPaid: bill.delivery, address: purchase.address, at: stamp() });
  } else {
    for (const line of lines) {
      const dish = outlet?.menu.find(row => row.id === line.id);
      if (dish) dish.stock = Math.max(0, dish.stock - line.qty);
    }
    work.orders.push({ id, user, outlet: purchase.outlet, lines, mode: purchase.mode, address: purchase.address, pickupTime: purchase.pickupTime,
      at: stamp(), step: 0, bill, reference, payment: draft.payment });
  }
  draft.paidRef = reference;
  draft.completed = id;
  if (purchase.reward && rewardCost) {
    (work.rewardUses ??= []).push({ campaign: purchase.reward, user, order: id, amount: rewardCost, date: today() });
  }
  const paymentLabel = draft.payment === "Razorpay test" ? "Razorpay test payment" : "Simulated payment";
  notify(work, user, "purchase:" + id, plan ? "Your Campus Food membership is active" : "Your Campus Food order is confirmed",
    `${plan?.name ?? outlet?.name ?? "Campus outlet"} · ${money(bill.total)} · ${paymentLabel} · receipt ${reference}. Open CampusFood to view the receipt.`);
}

const riders = [
  { name: "Nitin · simulated", lat: 30.2674, lng: 77.9951 },
  { name: "Isha · simulated", lat: 30.2701, lng: 77.9971 },
  { name: "Arun · simulated", lat: 30.2661, lng: 77.9993 },
];

export async function act(ctx: { work: Workspace; actor: Actor | null; session?: Db["sessions"][string] }, body: Record<string, unknown>, image?: File) {
  const { work, actor, session } = ctx;
  const type = string(body.action);
  if (type === "signOut" && session) { session.actor = null; return {}; }
  if (type === "scenario") {
    requireThat(demoMode() && session, "Demo access is disabled.", 403);
    const id = string(body.id);
    requireThat(work.users.some(u => u.id === id), "Unknown demo scenario.");
    session.actor = id;
    return {};
  }
  requireThat(actor, "Sign in to continue.", 401);
  const uid = actor.id;
  const customer = actor.role === "student";
  const owned = (id: unknown) => {
    requireThat(actor.role === "owner" && actor.outletId === id, "This action belongs to the outlet owner.", 403);
    return work.outlets.find(o => o.id === id)!;
  };
  const staff = () => requireThat(actor.role === "admin", "Admin approval is required.", 403);
  const confirmed = () => requireThat(body.confirmed === true, "Confirm this change to continue.", 409);
  if (type === "deliveryQuote") {
    requireThat(customer, "Use a student account to check delivery.", 403);
    const outlet = work.outlets.find(o => o.id === body.outlet && o.active);
    const address = validateAddress(body.address as Address);
    requireThat(outlet && canDeliver(outlet, address), "This address is outside the outlet's delivery area.");
    return { delivery: await quoteDelivery(outlet, address) };
  } else if (type === "birthday") {
    requireThat(customer, "A student account is required.", 403);
    const date = string(body.birthday, 12);
    if (body.consent !== true) {
      delete actor.birthday;
    } else {
      requireThat(validDate(date) && date <= today() && date >= "1900-01-01", "Enter a valid birthday.");
      actor.birthday = date;
    }
  } else if (type === "campaign") {
    staff();
    const name = string(body.name, 80), starts = string(body.starts, 12), ends = string(body.ends, 12);
    requireThat(name && validDate(starts) && validDate(ends) && starts <= ends && ends >= today(), "Enter a campaign name and valid dates.");
    requireThat(body.audience === "Birthday" || body.audience === "Campus", "Choose a campaign audience.");
    requireThat(body.offer === "Discount" || body.offer === "Add-on", "Choose an offer type.");
    const outlet = body.outlet ? work.outlets.find(o => o.id === body.outlet && o.active) : undefined;
    requireThat(!body.outlet || outlet, "Choose a listed outlet.");
    const dish = body.offer === "Add-on" ? outlet?.menu.find(d => d.id === body.dish) : undefined;
    requireThat(body.offer !== "Add-on" || dish, "Choose an outlet and a complimentary dish.");
    const amount = dish ? dish.price : number(body.amount, 1, 10000);
    const budget = number(body.budget, amount, 1_000_000);
    (work.campaigns ??= []).push({ id: rid(), name, starts, ends, audience: body.audience, offer: body.offer,
      outlet: outlet?.id, dish: dish?.id, amount, budget, minimum: number(body.minimum, 0, 10000), enabled: true });
  } else if (type === "campaignStatus") {
    staff();
    if (body.enabled === false) confirmed();
    const campaign = work.campaigns?.find(c => c.id === body.id);
    requireThat(campaign && typeof body.enabled === "boolean", "Select a campaign and status.");
    campaign.enabled = body.enabled;
  } else if (type === "partnerApply") {
    requireThat(customer && !actor.partnerRequest, "There is already a partner request for this account.", 409);
    const note = string(body.note, 240);
    requireThat(note.length >= 5, "Enter the outlet name and campus operating details.");
    actor.partnerRequest = note;
  } else if (type === "partnerApprove") {
    staff();
    confirmed();
    const applicant = work.users.find(user => user.id === body.id && user.partnerRequest && user.role === "student");
    const outlet = work.outlets.find(row => row.id === body.outlet);
    requireThat(applicant && outlet && !work.interns.some(i => i.user === applicant.id), "Choose an eligible applicant and an existing outlet.");
    requireThat(!work.users.some(user => user.role === "owner" && user.outletId === outlet.id), "This outlet already has an owner.", 409);
    Object.assign(applicant, { role: "owner", outletId: outlet.id, partnerRequest: undefined });
    notify(work, applicant.id, "partner:" + applicant.id, "Campus Food partner access approved", `You can manage ${outlet.name} in the partner portal.`);
  } else if (type === "partnerReject") {
    staff();
    confirmed();
    const applicant = work.users.find(user => user.id === body.id && user.partnerRequest);
    requireThat(applicant, "There is no pending partner request.", 404);
    delete applicant.partnerRequest;
    notify(work, applicant.id, "partner-rejected:" + rid(), "Campus Food partner request reviewed", "Your request was declined. Contact campus support for more information.");
  } else if (type === "syncAccounts") {
    staff();
    requireThat(!demoMode(), "The demo directory uses its isolated records.", 409);
    for (const user of await loadVerifiedUsers()) syncVerifiedAccount(work, user);
  } else if (type === "accountStatus" || type === "accountAccess") {
    staff();
    confirmed();
    const target = work.users.find(user => user.id === body.id);
    requireThat(target && target.id !== actor.id && target.role !== "admin", "This account cannot be changed here.", 403);
    if (type === "accountStatus") {
      requireThat(typeof body.suspended === "boolean", "Choose an account status.");
      target.suspended = body.suspended;
    } else {
      requireThat(!work.interns.some(intern => intern.user === target.id), "Manage internship accounts through the internship roster.", 403);
      const role = body.role;
      requireThat(role === "student" || role === "owner", "Only student and outlet owner access can be assigned here.", 403);
      const outlet = role === "owner" ? work.outlets.find(row => row.id === body.outlet) : undefined;
      requireThat(role !== "owner" || outlet, "Select an outlet.");
      requireThat(!outlet || !work.users.some(user => user.id !== target.id && user.role === "owner" && user.outletId === outlet.id), "This outlet already has an assigned owner.", 409);
      const access: { role: "student" | "owner"; outletId?: string } = { role, outletId: outlet?.id };
      Object.assign(target, access);
      (work.accessOverrides ??= {})[target.id] = access;
    }
  } else if (type === "supportSubmit") {
    requireThat(customer, "Use a student account to contact campus support.", 403);
    const subject = string(body.subject, 100), message = string(body.message, 1200);
    const order = body.order ? work.orders.find(row => row.id === body.order && row.user === uid) : undefined;
    requireThat(subject && message && (!body.order || order), "Enter a subject, message and a valid order if applicable.");
    const rating = body.rating ? number(body.rating, 1, 5) : undefined;
    if (rating) {
      requireThat(order && order.step === ORDER_STEPS[order.mode].length - 1, "Feedback is available after your order is complete.");
      requireThat(!(work.support ?? []).some(ticket => ticket.order === order.id && ticket.rating), "Feedback is already recorded for this order.", 409);
    }
    (work.support ??= []).push({ id: rid(), user: uid, order: order?.id, outlet: order?.outlet, subject, message, rating, status: "Open", at: stamp() });
  } else if (type === "supportReview") {
    staff();
    const ticket = work.support?.find(row => row.id === body.id);
    requireThat(ticket, "Support ticket not found.", 404);
    requireThat(body.status === "Open" || body.status === "In review" || body.status === "Resolved", "Select a ticket status.");
    if (body.status === "Resolved") confirmed();
    ticket.status = body.status;
    ticket.reply = string(body.reply, 1200);
    if (ticket.reply) notify(work, ticket.user, "support-reply:" + rid(), "CampusFood support replied", "Open the support section of your account to read the reply.");
  } else if (type === "paymentReview") {
    staff();
    const reference = string(body.id, 80);
    requireThat(/^pay_[a-zA-Z0-9]+$/.test(reference) && work.drafts.some(draft => draft.paidRef === reference && draft.completed), "Recorded Razorpay payment not found.", 404);
    const payment = await razorpay("payments/" + encodeURIComponent(reference));
    requireThat(payment.id === reference && typeof payment.status === "string" && typeof payment.amount_refunded === "number", "Payment status could not be verified.", 502);
    const reviews = work.paymentReviews ??= [];
    const previous = reviews.find(review => review.reference === reference);
    const next = { reference, status: payment.status, refunded: payment.amount_refunded / 100, checkedAt: stamp() };
    if (previous) Object.assign(previous, next);
    else reviews.push(next);
  } else if (type === "enroll") {
    requireThat(customer && !actor.verified, "This student is already verified.", 403);
    const name = string(body.name), course = string(body.course), enrollment = string(body.enrollment);
    requireThat(name && course && enrollment, "Complete all enrollment fields.");
    Object.assign(actor, { name, course, enrollment: "Pending" });
  } else if (type === "studentReview") {
    staff();
    confirmed();
    const student = work.users.find(u => u.id === body.id && u.role === "student");
    requireThat(student?.enrollment === "Pending", "This enrollment is not pending.");
    student.verified = body.approved === true;
    student.enrollment = student.verified ? "Verified" : "Rejected";
    notify(work, student.id, `enrollment:${student.id}:${student.enrollment}`, "Campus enrollment update", `Your campus enrollment status is ${student.enrollment.toLowerCase()}.`);
  } else if (type === "prepare") {
    requireThat(customer, "Use a student account to check out.", 403);
    const dedupe = string(body.key, 80);
    requireThat(dedupe.length >= 12, "Checkout request needs a unique reference.");
    const input = body.purchase as Purchase;
    requireThat(input && typeof input === "object", "Checkout details are missing.");
    const fingerprint = createHash("sha256").update(JSON.stringify({
      outlet: input.outlet, mode: input.mode, planId: input.planId,
      address: input.mode === "Delivery" ? [input.address?.lat, input.address?.lng, input.address?.label] : undefined,
      pickupTime: input.mode === "Pickup" ? input.pickupTime : undefined, coupon: input.coupon, reward: input.reward,
      items: Array.isArray(input.items) ? input.items.map(row => [row?.id, row?.qty]).sort() : [],
    })).digest("hex");
    const payment = paymentMode();
    requireThat(payment !== "Unavailable", "Razorpay Test Mode needs server configuration.", 503);
    const keyed = work.drafts.find(row => row.dedupe === dedupe && row.user === uid);
    requireThat(!keyed?.fingerprint || keyed.fingerprint === fingerprint, "This checkout reference belongs to a different cart.", 409);
    if (keyed?.completed) return { draft: checkoutDraft(keyed) };
    const existing = keyed && !keyed.superseded ? keyed : payment === "Razorpay test" ? work.drafts.find(row =>
      row.user === uid && !row.completed && !row.superseded && row.fingerprint === fingerprint && row.payment === payment) : undefined;
    if (existing && Date.now() - existing.at < quoteLifetime) return { draft: checkoutDraft(existing) };
    if (existing?.payment === "Razorpay test") {
      // Recover a provider order whose creation response never reached CampusFood.
      if (!existing.gateway) {
        const lookup = await razorpay("orders?count=10&receipt=" + encodeURIComponent(existing.id)) as { items: { receipt: string; id: string }[] };
        existing.gateway = lookup.items.find(row => row.receipt === existing.id && /^order_[a-zA-Z0-9]+$/.test(row.id))?.id;
      }
      if (existing.gateway) {
        const status = await findProviderPayment(existing);
        if (status.payment) {
          completePurchase(work, existing, status.payment.id);
          return { draft: checkoutDraft(existing) };
        }
        requireThat(!status.pending, "Your previous payment is still pending. Check its status before trying again.", 409);
      }
      existing.superseded = true;
      existing.dedupe = "superseded:" + existing.id;
    } else if (existing) {
      throw new Problem("This checkout expired. Start a new checkout.", 409);
    }
    const deliveryOutlet = input.mode === "Delivery" ? work.outlets.find(o => o.id === input.outlet && o.active) : undefined;
    const deliveryAddress = input.mode === "Delivery" ? validateAddress(input.address) : undefined;
    if (deliveryAddress) requireThat(deliveryOutlet && canDeliver(deliveryOutlet, deliveryAddress), "This address is outside the outlet's delivery area.");
    const delivery = deliveryOutlet && deliveryAddress ? await quoteDelivery(deliveryOutlet, deliveryAddress) : undefined;
    const { purchase, bill, lines, plan, rewardCost } = quote(work, actor, input, undefined, delivery);
    const draft: Draft = { id: rid(), user: uid, dedupe, fingerprint, purchase, bill, lines, at: Date.now(), payment, rewardCost,
      planTerms: plan && structuredClone(plan) };
    work.drafts.push(draft);
    return { draft: checkoutDraft(draft) };
  } else if (type === "openPayment") {
    const draft = work.drafts.find(row => row.id === body.id && row.user === uid);
    requireThat(customer && draft?.payment === "Razorpay test", "Checkout session not found.", 404);
    if (draft.completed) return { draft: checkoutDraft(draft) };
    requireThat(!draft.superseded && Date.now() - draft.at < quoteLifetime, "This checkout expired. Start a new checkout.", 409);
    if (!draft.gateway) await openGatewayOrder(draft);
    else {
      const status = await findProviderPayment(draft);
      if (status.payment) completePurchase(work, draft, status.payment.id);
      else requireThat(!status.pending, "Payment is already pending. Check its status before paying again.", 409);
    }
    return { draft: checkoutDraft(draft) };
  } else if (type === "complete" || type === "paymentStatus") {
    const draft = work.drafts.find(row => row.id === body.id && row.user === uid);
    requireThat(customer && draft, "Checkout session not found.", 404);
    if (draft.completed) return { id: draft.completed, isPlan: !!draft.purchase.planId };
    if (draft.payment === "Razorpay test") {
      requireThat(draft.gateway, "This checkout has no Razorpay order yet.", 409);
      requireThat(testPairConfigured(), "Razorpay Test Mode credentials are not configured.", 503);
      const reference = type === "complete" ? verifyCallback(draft, body) : undefined;
      const status = await findProviderPayment(draft, reference);
      if (!status.payment) return { paymentStatus: status.refunded ? "refunded" : status.pending ? "pending" : status.failed ? "failed" : "unpaid",
        message: status.refunded ? "Razorpay shows this payment was refunded." : status.pending ? "Razorpay is still processing the payment. Check again shortly." :
          status.failed ? "Razorpay reports a failed payment. You can retry from the cart." : "Razorpay has not captured a payment for this checkout." };
      completePurchase(work, draft, status.payment.id);
    } else {
      requireThat(demoMode() && type === "complete", "Simulated checkout is disabled.", 403);
      requireThat(Date.now() - draft.at < quoteLifetime, "This checkout expired. Review your cart again.");
      const { bill, lines } = quote(work, actor, draft.purchase, draft.id, draft.bill.deliveryEstimate);
      requireThat(bill.subtotal === draft.bill.subtotal && bill.discount === draft.bill.discount &&
        bill.delivery === draft.bill.delivery && bill.total === draft.bill.total && lines.length === draft.lines.length &&
        lines.every((line, index) => {
          const saved = draft.lines[index];
          return line.id === saved.id && line.name === saved.name && line.price === saved.price && line.qty === saved.qty;
        }), "Items or prices changed. Review your cart again.", 409);
      completePurchase(work, draft, "SIM-" + draft.id.slice(0, 8));
    }
    return { id: draft.completed, isPlan: !!draft.purchase.planId, message: "Payment verified. Your receipt is ready." };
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
    requireThat(options.length >= 2 && options.length <= 8 && options.every(id => outlet.menu.some(d => d.id === id && !d.archived && d.slots.includes(slot) && d.group !== "Extras" && d.group !== "Drinks" && d.group !== "Sides")), "Choose two to eight dishes available for this meal period.");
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
    const date = body.dateISO ? string(body.dateISO, 10) : body.tomorrow === true ? today(1) : today();
    requireThat(validDate(date) && date >= today() && date <= today(6), "Choose a date in the next seven days.");
    requireThat(slots.includes(slot) && outlet.menu.some(d => d.id === dish && !d.archived && d.slots.includes(slot)), "Select a dish available for this meal period.");
    requireThat(!work.polls.some(p => p.outlet === outlet.id && p.slot === slot && p.date === date && p.confirmed !== undefined), "This menu was finalized by a student poll.");
    saveMenu(work, { outlet: outlet.id, date, slot, dish, source: "owner" });
  } else if (type === "rotation") {
    const outlet = owned(body.outlet);
    const slot = body.slot as Slot;
    const dishes = body.dishes;
    requireThat(outlet.type !== "Cafe" && slots.includes(slot) && Array.isArray(dishes) && dishes.length === 7 &&
      dishes.every(id => outlet.menu.some(dish => dish.id === id && !dish.archived && dish.slots.includes(slot))), "Choose seven valid dishes for this meal period.");
    const perOutlet = (work.rotations ??= {})[outlet.id] ??= {};
    // The form starts on today's date; store each choice at its corresponding rotation index.
    const start = rotationDay(today()) % 7;
    perOutlet[slot] = Array.from({ length: 7 }, (_, day) => dishes[(day - start + 7) % 7]);
    work.menus = work.menus.filter(menu => menu.outlet !== outlet.id || menu.slot !== slot || menu.source !== "seed");
    rollSchedule(work);
  } else if (type === "outletHours") {
    const outlet = owned(body.outlet);
    const hours = string(body.hours, 100);
    requireThat(hours.length >= 5, "Enter operating hours.");
    outlet.hours = hours;
  } else if (type === "addDish" || type === "dish" || type === "archiveDish") {
    const outlet = owned(body.outlet);
    const previous = outlet.menu.find(d => d.id === body.id);
    if (type !== "addDish") requireThat(previous, "Dish not found.", 404);
    if (type === "archiveDish") {
      confirmed();
      requireThat(typeof body.archived === "boolean", "Select a menu visibility status.");
      const dish = previous!;
      requireThat(body.archived || !outlet.menu.some(row => row.id !== dish.id && !row.archived && row.name.toLowerCase() === dish.name.toLowerCase()),
        "A listed dish already uses this name.", 409);
      dish.archived = body.archived;
    } else {
      const price = number(body.price, 1, 10_000);
      const stock = number(body.stock, 0, 1000);
      if (type === "dish" && body.name === undefined && !image) {
        const dish = previous!;
        requireThat(dish.discountedPrice === undefined || dish.discountedPrice < price, "Update the discount before lowering the selling price.");
        Object.assign(dish, { price, stock });
      } else {
        const name = string(body.name, 70);
        const meal = (body.mealCategory ?? body.slot ?? previous?.mealCategory ?? previous?.slots[0]) as MealCategory;
        const group = string(body.group, 60) || previous?.group || meal;
        const stockPhoto = body.image === undefined ? previous?.image : string(body.image, 40) || undefined;
        requireThat(name && (slots.includes(meal as Slot) || meal === "Snacks") &&
          (!stockPhoto || Object.hasOwn(ASSETS, stockPhoto)), "Enter a dish name, food category and meal category.");
        requireThat(!outlet.menu.some(d => d.id !== previous?.id && !d.archived && d.name.toLowerCase() === name.toLowerCase()), "This dish already exists.", 409);
        requireThat(previous || outlet.menu.length < 150, "This outlet has reached its menu capacity.", 409);
        const discountedPrice = body.discountedPrice ? number(body.discountedPrice, 1, price - 1) : undefined;
        const values: Dish = { id: previous?.id ?? rid(), name, group, price, discountedPrice, stock,
          slots: meal === "Snacks" ? [] : previous && !previous.mealCategory && previous.slots[0] === meal ? previous.slots : [meal],
          mealCategory: meal, veg: body.diet === "Vegetarian", image: stockPhoto, ingredients: string(body.ingredients, 550),
          protein: body.protein ? number(body.protein, 0, 150) : undefined,
          calories: body.calories ? number(body.calories, 1, 2500) : undefined,
          available: body.availability !== "Sold out", archived: previous?.archived,
          photo: body.removePhoto === "on" ? undefined : previous?.photo,
        };
        if (image) values.photo = await saveMenuImage(outlet.id, await optimizeMenuImage(image));
        if (previous) Object.assign(previous, values);
        else outlet.menu.push(values);
      }
    }
  } else if (type === "plan" || type === "capacity") {
    const outlet = owned(body.outlet);
    if (type === "capacity") outlet.capacity = number(body.capacity, 1, 500);
    else if (type === "plan") {
      requireThat(outlet.type !== "Cafe", "This cafe does not offer memberships.", 403);
      const plan = outlet.plans.find(p => p.id === body.id);
      if (body.id) requireThat(plan, "Plan not found.", 404);
      const price = number(body.price, 1, 50_000);
      if (plan && body.name === undefined) plan.price = price;
      else {
        const name = string(body.name, 75);
        const mealSlots = slots.filter(slot => Array.isArray(body.slots) && body.slots.includes(slot));
        requireThat(name && mealSlots.length > 0 && !outlet.plans.some(row => row.id !== plan?.id && row.name.toLowerCase() === name.toLowerCase()), "Enter a unique plan name and select at least one meal period.");
        const days = number(body.days, 1, 30);
        const fee = body.fee === undefined ? plan?.fee ?? 0 : number(body.fee, 0, 1000);
        const values = { name, price, slots: mealSlots, days, fee };
        if (plan) Object.assign(plan, values);
        else outlet.plans.push({ id: rid(), ...values });
      }
    }
  } else if (type === "expense") {
    const outlet = owned(body.outlet);
    const category = string(body.category);
    requireThat(EXPENSE_CATEGORIES.includes(category), "Choose an expense category.");
    const note = string(body.note, 240);
    requireThat(note, "Add an expense description.");
    const date = body.date ? string(body.date, 10) : today();
    requireThat(validDate(date) && date <= today(), "Enter an expense date on or before today.");
    work.expenses.push({ id: rid(), outlet: outlet.id, date, category, note, amount: number(body.amount, 1, 1_000_000) });
  } else if (type === "apply") {
    requireThat(customer && actor.verified && /hotel management|bhm/i.test(actor.course ?? ""), "Only verified Hotel Management students can apply.", 403);
    requireThat(!work.interns.some(i => i.user === uid) && !work.applications.some(a => a.user === uid && a.status !== "Rejected"), "An active application or internship already exists.", 409);
    const application: Application = { id: rid(), user: uid, course: actor.course!, status: "Submitted", name: string(body.name),
      email: string(body.email), enrollment: string(body.enrollment), year: string(body.year), department: string(body.department),
      availability: string(body.availability), motivation: string(body.motivation, 800), contact: string(body.contact) };
    requireThat(application.name && /@(?:[a-z0-9-]+\.)*geu\.ac\.in$/i.test(application.email) && application.enrollment &&
      application.year && application.availability && application.motivation && DEPARTMENTS.includes(application.department), "Enter your Graphic Era email and all required application details.");
    work.applications.push(application);
    notify(work, uid, "intern-apply:" + application.id, "Internship application received", `Your Campus Culinary Cafe application for ${application.department} is ready for campus review.`);
  } else if (type === "applicationReview") {
    staff();
    const application = work.applications.find(a => a.id === body.id);
    requireThat(application, "Application not found.", 404);
    const status = body.status as Application["status"];
    if (status === "Approved" || status === "Rejected") confirmed();
    const options: Partial<Record<Application["status"], Application["status"][]>> = {
      Submitted: ["Under review", "Approved", "Rejected"], "Under review": ["Approved", "Rejected"], Approved: ["Enrolled"],
    };
    requireThat(options[application.status]?.includes(status), "Invalid application transition.");
    const student = work.users.find(u => u.id === application.user);
    requireThat(status === "Rejected" || student?.verified && /hotel management|bhm/i.test(student.course ?? ""), "Student eligibility needs verification.");
    application.status = status;
    if (status === "Approved") work.interns.push(seededIntern(application.user));
    if (status === "Approved" || status === "Rejected") notify(work, application.user, "intern-decision:" + application.id, "Campus Culinary Cafe application update",
      `Your internship application was ${status.toLowerCase()}. Open the Student Program page for details.`);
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
  } else if (type === "internOversight" || type === "internTaskAssign") {
    requireThat(actor.role === "admin" || (actor.role === "owner" && actor.outletId === "campus-culinary-cafe"),
      "Campus admin or cafe supervisor access is required.", 403);
    const intern = work.interns.find(i => i.user === body.id);
    requireThat(intern, "Internship not found.", 404);
    if (type === "internTaskAssign") {
      const title = string(body.title, 140);
      requireThat(title, "Enter a task description.");
      requireThat(!intern.tasks.some(task => !task.done && task.title.toLowerCase() === title.toLowerCase()), "An open task with this title already exists.", 409);
      const due = string(body.due, 10) || today();
      requireThat(validDate(due), "Choose a valid task due date.");
      const task = { id: rid(), title, done: false, due };
      intern.tasks.push(task);
      notify(work, intern.user, "intern-task:" + task.id, "New internship task", title);
    } else if (body.claim) {
      const claim = intern.claims.find(c => c.id === body.claim && c.status === "Pending");
      requireThat(claim, "Claim is not pending.", 409);
      claim.status = body.approved === true ? "Approved" : "Rejected";
      notify(work, intern.user, "intern-claim:" + claim.id, "Internship reimbursement update", `Your ${money(claim.amount)} reimbursement request was ${claim.status.toLowerCase()}.`);
    } else {
      const stipend = number(body.stipend, 0, 100_000);
      const paid = number(body.paid, 0, stipend), hours = number(body.hours, 0, 400);
      const shift = string(body.shift), attendance = string(body.attendance);
      const date = string(body.date, 10) || today();
      requireThat(validDate(date) && date <= today(), "Choose a valid attendance date on or before today.");
      const month = date.slice(0, 7);
      intern.attendanceLog = [...(intern.attendanceLog ?? []).filter(row => row.date !== date), { date, shift, status: attendance, hours }];
      intern.stipendLog = [...(intern.stipendLog ?? []).filter(row => row.month !== month), { month, stipend, paid }];
      const latest = intern.attendanceLog.reduce((a, b) => a.date > b.date ? a : b);
      const latestPay = intern.stipendLog.reduce((a, b) => a.month > b.month ? a : b);
      Object.assign(intern, { stipend: latestPay.stipend, paid: latestPay.paid,
        hours: latest.hours, shift: latest.shift, attendance: latest.status, feedback: string(body.feedback, 300) });
    }
  } else if (type === "outletReview") {
    staff();
    confirmed();
    requireThat(typeof body.active === "boolean", "Select a listing status.");
    const outlet = work.outlets.find(o => o.id === body.id);
    requireThat(outlet, "Outlet not found.", 404);
    outlet.active = body.active === true;
  } else if (type === "partnership") {
    staff();
    const note = string(body.note, 240);
    requireThat(note, "Add a partnership status.");
    work.partnership = note;
    if (body.reviewDate !== undefined) {
      const reviewDate = string(body.reviewDate, 10);
      requireThat(!reviewDate || validDate(reviewDate), "Enter a valid review date.");
      work.partnershipRecord = { contact: string(body.contact, 100), reviewDate, updatedAt: stamp() };
    }
  } else throw new Problem("Unknown action.", 404);
  if (actor.role === "owner" || actor.role === "admin") {
    const audit = work.audit ??= [];
    audit.push({ id: rid(), actor: actor.id, name: actor.name, action: type,
      record: string(body.id, 80) || string(body.outlet, 80) || undefined, at: stamp() });
  }
  return {};
}

function saveMenu(work: Workspace, menu: Daily) {
  work.menus = work.menus.filter(m => m.outlet !== menu.outlet || m.date !== menu.date || m.slot !== menu.slot);
  work.menus.push(menu);
}
