import { expect, test } from "@playwright/test";
import { DEMO_ADDRESS } from "../lib/catalog";

test("delivery quotes are included in food and membership checkout", async ({ request }) => {
  await request.get("/api/campus");
  const action = async (action: string, data: object) => {
    const response = await request.post("/api/campus", { data: { action, ...data } });
    expect(response.ok()).toBeTruthy();
    return response.json();
  };
  await action("scenario", { id: "student" });
  const quote = await action("deliveryQuote", { outlet: "ghar-ka-swaad", address: DEMO_ADDRESS });
  expect(quote.delivery.fee).toBeGreaterThanOrEqual(15);
  const food = await action("prepare", { key: crypto.randomUUID(), purchase: {
    outlet: "ghar-ka-swaad", mode: "Delivery", address: DEMO_ADDRESS, items: [{ id: "chole", qty: 1 }],
  } });
  expect(food.draft.bill.delivery).toBe(food.draft.bill.deliveryEstimate.fee);
  const plan = await action("prepare", { key: crypto.randomUUID(), purchase: {
    outlet: "ghar-ka-swaad", mode: "Delivery", address: DEMO_ADDRESS, planId: "lunch", items: [],
  } });
  expect(plan.draft.bill.deliveryMeals).toBe(26);
  expect(plan.draft.bill.delivery).toBe(plan.draft.bill.deliveryEstimate.fee * 26);
});
