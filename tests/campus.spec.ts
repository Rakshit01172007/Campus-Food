import { expect, test, type APIRequestContext, type Page } from "@playwright/test";
import { join } from "node:path";
import { CAMPUS, CATALOG, DEMO_ADDRESS, today } from "../lib/catalog";
import type { Snapshot } from "../lib/model";

type ApiResult = { state: Snapshot; draft?: { id: string }; id?: string; redemption?: { code: string } };
const scenario = (request: APIRequestContext, id: string) => action(request, "scenario", { id });

async function action(request: APIRequestContext, actionName: string, data: Record<string, unknown> = {}, status = 200) {
  const res = await request.post("/api/campus", { data: { action: actionName, ...data } });
  expect(res.status(), `${actionName} failed (${JSON.stringify(data)}): ${await res.text()}`).toBe(status);
  return await res.json() as ApiResult;
}
async function subscribe(request: APIRequestContext, outlet: string, planId: string) {
  const prepared = await action(request, "prepare", { key: crypto.randomUUID(), purchase: { outlet, planId, mode: "Pickup", items: [] } });
  const paid = await action(request, "complete", { id: prepared.draft!.id });
  const retry = await action(request, "complete", { id: prepared.draft!.id });
  expect(retry.id).toEqual(paid.id);
  expect(retry.state.memberships.filter(m => m.id === paid.id)).toHaveLength(1);
  return paid;
}
async function open(page: Page, route: string) {
  await page.goto("/#" + route);
  await expect(page.getByRole("link", { name: /Profile for/ }).first()).toBeVisible();
}

test("location, delivery order, quantity, persistence and rider timeline", async ({ page, context, request }) => {
  const screenshots = process.env.CAMPUS_SCREENSHOT_DIR;
  await page.setViewportSize({ width: 390, height: 844 });
  const errors: string[] = [];
  page.on("pageerror", err => errors.push(err.message));
  page.on("console", msg => { if (msg.type() === "error" && /hydration|validateDOMNesting/i.test(msg.text())) errors.push(msg.text()); });
  await context.grantPermissions(["geolocation"]);
  await context.setGeolocation({ latitude: CAMPUS.lat, longitude: CAMPUS.lng, accuracy: 12 });
  await open(page, "home");
  await page.locator(".location-btn").click();
  await page.getByRole("button", { name: "Use current location" }).click();
  await expect(page.getByText("GPS accuracy ±12 m", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: /Graphic Era Main Gate/ }).click();
  await page.getByRole("button", { name: "Confirm delivery location" }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: /Graphic Era Main Gate/ })).toBeVisible();
  await page.getByRole("link", { name: /Campus Brew Cafe/ }).click();
  await page.getByRole("button", { name: "Add Veg Sandwich", exact: true }).click();
  await page.getByRole("button", { name: "Add one Veg Sandwich", exact: true }).click();
  await page.getByRole("button", { name: "Add Cold Coffee", exact: true }).click();
  await page.getByRole("button", { name: "View cart", exact: false }).click();
  await expect(page.getByRole("heading", { name: "Your cart" })).toBeVisible();
  if (screenshots) await page.screenshot({ path: join(screenshots, "cart-390.png") });
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await expect(page.getByText("−₹30")).toBeVisible();
  await page.getByRole("button", { name: "Proceed to pay" }).click();
  await expect(page.getByRole("button", { name: "Confirm demo payment" })).toBeVisible();
  await expect(page.getByText("Campus demo payment", { exact: true })).toBeVisible();
  if (screenshots) await page.screenshot({ path: join(screenshots, "checkout-390.png") });
  await page.getByRole("button", { name: "Confirm demo payment" }).click();
  await expect(page.getByRole("heading", { name: "Placed", exact: true })).toBeVisible();
  if (screenshots) await page.screenshot({ path: join(screenshots, "order-tracking-390.png") });
  const current = await page.request.get("/api/campus").then(r => r.json()) as ApiResult;
  const order = current.state.orders[0];
  expect(order.lines.find(l => l.id === "sandwich")?.qty).toBe(2);
  expect(order.bill.total).toBe(order.bill.subtotal - order.bill.discount + (order.bill.deliveryEstimate?.fee ?? 0));
  await scenario(page.request, "owner:campus-brew-cafe");
  for (const step of [0, 1, 2, 3, 4]) await action(page.request, "orderAdvance", { id: order.id, step });
  await scenario(page.request, "student");
  await page.reload();
  await expect(page.getByRole("heading", { name: "Delivered", exact: true })).toBeVisible();
  expect(errors).toEqual([]);
  await request.get("/api/campus");
  await action(request, "prepare", { key: crypto.randomUUID(), purchase: { outlet: "campus-brew-cafe", mode: "Delivery", items: [{ id: "coffee", qty: 1 }], address: { ...DEMO_ADDRESS, lat: 28.6, lng: 77.2 } } }, 400);
});

test("demo map and manual fallback after denied location", async ({ page }) => {
  const screenshots = process.env.CAMPUS_SCREENSHOT_DIR;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "geolocation", { value: { getCurrentPosition: (_success: unknown, failure: (value: object) => void) => failure({ code: 1 }) } });
  });
  await open(page, "home");
  await page.locator(".location-btn").click();
  if (screenshots) await page.screenshot({ path: join(screenshots, "location-selector-390.png") });
  await page.getByRole("button", { name: "Use current location" }).click();
  await expect(page.getByText("Location permission was denied", { exact: false })).toBeVisible();
  await page.getByRole("textbox", { name: "Address search or label" }).fill("Graphic Era");
  await page.getByRole("button", { name: /Graphic Era Main Gate/ }).click();
  await page.getByRole("button", { name: "Confirm delivery location" }).click();
  await expect(page.getByRole("button", { name: /Graphic Era Main Gate/ })).toBeVisible();
  await page.getByRole("button", { name: "Show map" }).click();
  await expect(page.locator(".map-marker.outlet")).toHaveCount(5);
  const mapBounds = await page.locator(".campus-map").boundingBox();
  const outletBounds = await page.locator(".map-marker.outlet").all();
  expect(mapBounds).not.toBeNull();
  for (const marker of outletBounds) {
    const bounds = await marker.boundingBox();
    expect(bounds).not.toBeNull();
    expect(bounds!.x).toBeGreaterThanOrEqual(mapBounds!.x);
    expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(mapBounds!.x + mapBounds!.width + 1);
    expect(bounds!.y).toBeGreaterThanOrEqual(mapBounds!.y);
    expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(mapBounds!.y + mapBounds!.height + 1);
  }
  await page.locator(".campus-map").scrollIntoViewIfNeeded();
  if (screenshots) await page.screenshot({ path: join(screenshots, "map-discovery-390.png") });
});

test("mess and FitMeals purchases, outlet-bound voting, menu confirmation, PIN, expenses and owner authorization", async ({ request }) => {
  await request.get("/api/campus");
  await action(request, "vote", { id: "missing", option: 0 }, 400);
  const meal = await subscribe(request, "ghar-ka-swaad", "lunch-dinner");
  expect(meal.state.memberships[0].remaining).toBe(52);
  const fitness = await subscribe(request, "fitclub-kitchen", "fit-basic");
  expect(fitness.state.memberships).toHaveLength(2);
  const tomorrowFitMenu = fitness.state.menus.filter(m => m.outlet === "fitclub-kitchen" && m.date === today(1));
  expect(tomorrowFitMenu.map(m => m.slot)).toEqual(["Breakfast", "Lunch", "Dinner"]);
  expect(new Set(tomorrowFitMenu.map(m => m.dish)).size).toBe(3);
  expect(fitness.state.outlets.find(o => o.id === "fitclub-kitchen")?.menu.filter(d => d.slots.includes("Breakfast")).length).toBeGreaterThanOrEqual(4);
  const allOutletTomorrowMenus = CATALOG.flatMap(outlet => fitness.state.menus.filter(m => m.outlet === outlet.id && m.date === today(1)));
  expect(allOutletTomorrowMenus).toHaveLength(CATALOG.length * 3);
  await scenario(request, "owner:fitclub-kitchen");
  await action(request, "publishPoll", { outlet: "fitclub-kitchen", slot: "Breakfast", close: "23:59", options: ["oats", "besan-chilla"] });
  await action(request, "publishPoll", { outlet: "fitclub-kitchen", slot: "Breakfast", close: "23:59", options: ["soya-bowl", "besan-chilla"] }, 400);
  await scenario(request, "student");
  const fitPlus = await subscribe(request, "fitclub-kitchen", "fit-plus");
  const fitBreakfastPoll = fitPlus.state.polls.find(p => p.outlet === "fitclub-kitchen" && p.slot === "Breakfast" && p.date === today(1))!;
  await action(request, "vote", { id: fitBreakfastPoll.id, option: 0 });
  await scenario(request, "owner:campus-brew-cafe");
  await action(request, "publishPoll", { outlet: "campus-brew-cafe", slot: "Breakfast", close: "23:59", options: ["brew-poha", "brew-paratha"] });
  const cafeBreakfastPoll = (await scenario(request, "student")).state.polls.find(p => p.outlet === "campus-brew-cafe" && p.slot === "Breakfast" && p.date === today(1))!;
  await scenario(request, "guest-student");
  await action(request, "vote", { id: cafeBreakfastPoll.id, option: 0 }, 403);
  await scenario(request, "student");
  await action(request, "vote", { id: cafeBreakfastPoll.id, option: 0 });
  const pin = await action(request, "redeem", { id: meal.id, slot: "Lunch" });
  await scenario(request, "owner:campus-brew-cafe");
  await action(request, "verifyPin", { outlet: "ghar-ka-swaad", code: pin.redemption!.code }, 403);
  await scenario(request, "owner:ghar-ka-swaad");
  const payload = { outlet: "ghar-ka-swaad", close: "23:59" };
  const result = await action(request, "publishPoll", { ...payload, slot: "Lunch", options: ["rajma", "chole"] });
  const poll = result.state.polls.find(p => p.outlet === "ghar-ka-swaad" && p.slot === "Lunch" && p.date === today(1))!;
  await action(request, "publishPoll", { ...payload, slot: "Dinner", options: ["aloo-gobi", "mix-veg"] });
  await action(request, "verifyPin", { outlet: "ghar-ka-swaad", code: pin.redemption!.code });
  await action(request, "verifyPin", { outlet: "ghar-ka-swaad", code: pin.redemption!.code }, 409);
  await action(request, "dish", { outlet: "ghar-ka-swaad", id: "rajma", price: 81, stock: 23 });
  await action(request, "expense", { outlet: "ghar-ka-swaad", category: "Raw materials", note: "Demo lentils", amount: 250 });
  await scenario(request, "guest-student");
  await action(request, "vote", { id: poll.id, option: 0 }, 403);
  await scenario(request, "student");
  await action(request, "vote", { id: poll.id, option: 0 });
  await action(request, "vote", { id: poll.id, option: 1 }, 409);
  await scenario(request, "owner:ghar-ka-swaad");
  await action(request, "closePoll", { id: poll.id });
  await action(request, "confirmPoll", { id: poll.id, option: 1 }, 400);
  await action(request, "confirmPoll", { id: poll.id, option: 0 });
  const student = await scenario(request, "student");
  expect(student.state.expenses).toHaveLength(0);
  expect(student.state.memberships.find(m => m.id === meal.id)?.remaining).toBe(51);
  expect(student.state.outlets[0].menu.find(d => d.id === "rajma")?.price).toBe(81);
  expect(student.state.menus.find(m => m.outlet === "ghar-ka-swaad" && m.slot === "Lunch" && m.date === today(1))?.dish).toBe("rajma");
});

test("university cafe order, HM approval, limited intern access and claims", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, "program");
  await page.getByRole("button", { name: /Explore the cafe/ }).click();
  await expect(page.getByRole("heading", { name: "Campus Culinary Cafe", exact: true })).toBeVisible();
  const request = page.request;
  const prep = await action(request, "prepare", { key: crypto.randomUUID(), purchase: { outlet: "campus-culinary-cafe", mode: "Dine-in", items: [{ id: "maggi", qty: 1 }] } });
  await action(request, "complete", { id: prep.draft!.id });
  await open(page, "program/apply");
  await page.getByLabel("University enrollment number").fill("DEMO-HM-100");
  await page.getByLabel("University email").fill("student@geu.ac.in");
  await page.getByLabel("Availability").fill("Weekdays 2 to 5");
  await page.getByLabel("Motivation for joining").fill("Learn campus kitchen operations.");
  await page.getByRole("button", { name: "Submit application" }).click();
  await expect(page.getByText("Kitchen Operations · Submitted")).toBeVisible();
  const status = await request.get("/api/campus").then(r => r.json()) as ApiResult;
  const app = status.state.applications[0];
  await action(request, "applicationReview", { id: app.id, status: "Approved" }, 403);
  await page.getByRole("link", { name: /Profile for/ }).click();
  await page.getByRole("button", { name: "Campus admin" }).click();
  await expect(page.getByRole("heading", { name: "Campus administration" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve internship" })).toBeVisible();
  const screenshots = process.env.CAMPUS_SCREENSHOT_DIR;
  if (screenshots) await page.screenshot({ path: join(screenshots, "admin-application-review-390.png") });
  await page.getByRole("button", { name: "Approve internship" }).click();
  await page.getByRole("button", { name: "Confirm change" }).click();
  await expect(page.getByRole("button", { name: "Record enrollment" })).toBeVisible();
  const internState = await scenario(request, "student");
  expect(internState.state.actor?.role).toBe("intern");
  expect(internState.state.interns).toHaveLength(1);
  expect(internState.state.expenses).toEqual([]);
  await action(request, "capacity", { outlet: "campus-culinary-cafe", capacity: 100 }, 403);
  await action(request, "internOversight", { id: app.id, stipend: 50000 }, 403);
  await page.getByRole("link", { name: /Profile for/ }).click();
  await page.getByRole("button", { name: "Approved HM intern" }).click();
  await expect(page.getByRole("heading", { name: "My internship" })).toBeVisible();
  await action(request, "capacity", { outlet: "campus-culinary-cafe", capacity: 100 }, 403);
  await action(request, "internOversight", { id: app.id, stipend: 50000 }, 403);
  if (screenshots) await page.screenshot({ path: join(screenshots, "intern-dashboard-390.png") });
  await expect(page.getByText("₹5,000 monthly stipend")).toBeVisible();
  await page.getByRole("button", { name: "Mark complete" }).first().click();
  await page.getByRole("button", { name: "Open expense reimbursements" }).click();
  await page.getByLabel("Expense description").fill("Training apron");
  await page.getByLabel("Amount ₹").fill("150");
  await page.getByRole("button", { name: "Submit claim" }).click();
  await expect(page.getByText("Training apron · ₹150")).toBeVisible();
});

test("birthday rewards require consent, eligibility and a single successful redemption", async ({ request }) => {
  await request.get("/api/campus");
  const campaign = { name: "Birthday Cafe Offer", audience: "Birthday", offer: "Discount", outlet: "campus-brew-cafe",
    minimum: 50, amount: 20, budget: 20, starts: today(), ends: today(7) };
  await action(request, "campaign", campaign, 403);
  await scenario(request, "admin");
  const created = await action(request, "campaign", campaign);
  const id = created.state.campaigns![0].id;
  await scenario(request, "student");
  const purchase = { outlet: campaign.outlet, mode: "Pickup", items: [{ id: "sandwich", qty: 1 }], reward: id };
  await action(request, "prepare", { key: crypto.randomUUID(), purchase }, 400);
  const profile = await action(request, "birthday", { birthday: "2000-" + today().slice(5), consent: true });
  expect(profile.state.rewards?.map(reward => reward.id)).toContain(id);
  const key = crypto.randomUUID();
  const prepared = await action(request, "prepare", { key, purchase });
  const repeat = await action(request, "prepare", { key, purchase });
  expect(repeat.draft?.id).toBe(prepared.draft?.id);
  await action(request, "prepare", { key: crypto.randomUUID(), purchase }, 409);
  const paid = await action(request, "complete", { id: prepared.draft!.id });
  expect(paid.state.orders[0].bill.total).toBe(39);
  expect(paid.state.rewards?.[0].redeemed?.order).toBe(paid.id);
  expect(paid.state.notifications?.some(notice => notice.title === "Campus Food order confirmed")).toBe(true);
  await action(request, "prepare", { key: crypto.randomUUID(), purchase }, 409);
  const admin = await scenario(request, "admin");
  expect(admin.state.campaigns?.[0]).toMatchObject({ spent: 20, redemptions: 1 });
  expect(admin.state.students.find(student => student.id === "student")?.birthday).toBeUndefined();
});

test("responsive screenshots and horizontal overflow", async ({ page }) => {
  const screenshots = process.env.CAMPUS_SCREENSHOT_DIR;
  await open(page, "home");
  for (const width of [375, 390, 768, 1024, 1440, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.locator("body").evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(width);
    if (screenshots) await page.screenshot({ path: join(screenshots, `home-${width}.png`) });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  const routes = [["outlet", "outlet/ghar-ka-swaad"], ["campus-cafe", "outlet/campus-brew-cafe"], ["fitmeals", "fitmeals"], ["plans", "plans"], ["polls", "polls"], ["memberships", "memberships"], ["student-program", "program"], ["internship", "program/apply"], ["profile", "profile"]] as const;
  for (const [name, route] of routes) {
    await page.goto("/#" + route);
    await expect(page.getByRole("main")).toBeVisible();
    if (route === "polls") {
      await expect(page.getByRole("heading", { name: "Vote on tomorrow’s menu" })).toBeVisible();
      await expect(page.locator(".poll")).toHaveCount(15);
      await expect(page.locator(".poll h3").first()).toContainText("Breakfast main");
    }
    expect(await page.locator("body").evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(390);
    if (screenshots) await page.screenshot({ path: join(screenshots, name + "-390.png"), fullPage: false });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  for (const [name, route] of routes) {
    await page.goto("/#" + route);
    await expect(page.getByRole("main")).toBeVisible();
    expect(await page.locator("body").evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(1440);
    if (screenshots) await page.screenshot({ path: join(screenshots, name + "-1440.png"), fullPage: false });
  }
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: "Campus admin" }).click();
  await expect(page.getByRole("heading", { name: "Campus administration" })).toBeVisible();
  if (screenshots) await page.screenshot({ path: join(screenshots, "admin-390.png"), fullPage: false });
  await page.goto("/#profile");
  await page.getByLabel("Outlet owner scenario").selectOption("fitclub-kitchen");
  await expect(page.getByRole("heading", { name: "FitClub Kitchen" })).toBeVisible();
  if (screenshots) await page.screenshot({ path: join(screenshots, "owner-dashboard-390.png"), fullPage: false });
  await page.getByRole("button", { name: "Voting & menus" }).click();
  const menuMeal = page.locator('.ops-body .app-form select[name="slot"]').first();
  await menuMeal.selectOption("Dinner");
  const dinnerDishes = await page.locator('select[name="dish"] option').allTextContents();
  expect(dinnerDishes).toContain("Paneer Rice Bowl");
  expect(dinnerDishes).not.toContain("Soya Rice Bowl");
  await menuMeal.selectOption("Breakfast");
  const breakfastDishes = await page.locator('select[name="dish"] option').allTextContents();
  expect(breakfastDishes).toContain("Besan Chilla & Curd");
  expect(breakfastDishes).not.toContain("Soya Rice Bowl");
  const breakfastPollChoices = await page.locator(".check-grid label").allTextContents();
  expect(breakfastPollChoices).toContain("Besan Chilla & Curd");
  expect(breakfastPollChoices).not.toContain("Soya Rice Bowl");
  if (screenshots) await page.screenshot({ path: join(screenshots, "fitclub-voting-390.png"), fullPage: false });
  expect(CATALOG.map(o => o.menu.length)).toEqual([23, 21, 14, 13, 12]);
});

test("each outlet changes only its own catalog and admins can suspend permitted accounts", async ({ request }) => {
  await request.get("/api/campus");
  for (const outlet of CATALOG) {
    const other = CATALOG.find(row => row.id !== outlet.id)!;
    await scenario(request, "owner:" + outlet.id);
    const own = await action(request, "outletHours", { outlet: outlet.id, hours: "9:00 am to 5:00 pm" });
    expect(own.state.actor?.outletId).toBe(outlet.id);
    expect(own.state.outlets.find(row => row.id === outlet.id)?.hours).toBe("9:00 am to 5:00 pm");
    await action(request, "outletHours", { outlet: other.id, hours: "9:00 am to 5:00 pm" }, 403);
    await action(request, "accountStatus", { id: "student", suspended: true, confirmed: true }, 403);
    if (outlet.type === "Cafe") await action(request, "plan", { outlet: outlet.id, name: "Incorrect plan" }, 403);
  }
  const student = await scenario(request, "student");
  expect(student.state.outlets.every(row => row.hours === "9:00 am to 5:00 pm")).toBe(true);
  expect(student.state.audit).toEqual([]);
  await action(request, "supportSubmit", { subject: "Help with the menu", message: "Could you clarify pickup hours?" });
  const admin = await scenario(request, "admin");
  expect(admin.state.audit?.filter(row => row.action === "outletHours")).toHaveLength(CATALOG.length);
  const ticket = admin.state.support?.[0];
  expect(ticket?.subject).toBe("Help with the menu");
  await action(request, "supportReview", { id: ticket!.id, status: "Resolved" }, 409);
  await action(request, "supportReview", { id: ticket!.id, status: "Resolved", reply: "Pickup follows the published opening hours.", confirmed: true });
  await action(request, "accountAccess", { id: "student", role: "admin", confirmed: true }, 403);
  await action(request, "accountStatus", { id: "student", suspended: true }, 409);
  await action(request, "accountStatus", { id: "student", suspended: true, confirmed: true });
  await action(request, "accountStatus", { id: "student", suspended: false, confirmed: true });
  const answered = await scenario(request, "student");
  expect(answered.state.support?.[0]).toMatchObject({ status: "Resolved", reply: "Pickup follows the published opening hours." });
  const intern = await scenario(request, "intern");
  expect(intern.state.expenses).toEqual([]);
  expect(intern.state.accounts).toEqual([]);
  await action(request, "outletHours", { outlet: "campus-culinary-cafe", hours: "9:00 am to 5:00 pm" }, 403);
});
