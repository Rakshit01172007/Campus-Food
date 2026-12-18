import { expect, test } from "@playwright/test";
import { DEMO_ADDRESS } from "../lib/catalog";

test("campus browsing and pickup cart on mobile", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(address => localStorage.setItem("campus03-location", JSON.stringify(address)), DEMO_ADDRESS);
  await page.goto("/#directory");
  await page.getByRole("link", { name: /Ghar Ka Swaad/ }).first().click();
  await page.getByRole("button", { name: "Add Chole Chawal", exact: true }).click();
  await page.getByRole("button", { name: /View cart/ }).click();
  await page.getByRole("button", { name: "Pickup", exact: true }).click();
  await expect(page.getByRole("button", { name: "Proceed to pay" })).toBeEnabled();
  await expect(page.getByText("Collect at the outlet counter")).toBeVisible();
});

test("a distant location does not show Graphic Era outlets", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("campus03-location", JSON.stringify({
    label: "Bengaluru", source: "pin", lat: 12.9716, lng: 77.5946,
  })));
  await page.goto("/#directory");
  await expect(page.locator(".location-btn")).toContainText("Bengaluru");
  await expect(page.getByText("No CampusFood outlets match")).toBeVisible();
  await expect(page.getByRole("link", { name: /Ghar Ka Swaad/ })).toHaveCount(0);
});

test("student program, plans and voting pages render", async ({ page }) => {
  await page.addInitScript(address => localStorage.setItem("campus03-location", JSON.stringify(address)), DEMO_ADDRESS);
  await page.goto("/#plans");
  await expect(page.getByRole("heading", { name: "Campus meal plans" })).toBeVisible();
  await page.goto("/#fitmeals");
  await expect(page.getByRole("heading", { name: "FitMeals", exact: true })).toBeVisible();
  await page.goto("/#polls");
  await expect(page.getByRole("heading", { name: "Vote on tomorrow’s menu" })).toBeVisible();
  await page.goto("/#program");
  await expect(page.getByRole("heading", { name: "Graphic Era Student Program" })).toBeVisible();
  await page.goto("/#offers");
  await expect(page.getByRole("heading", { name: "Campus offers" })).toBeVisible();
});
