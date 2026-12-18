import { expect, test } from "@playwright/test";
import sharp from "sharp";
import { randomUUID } from "node:crypto";

test("owner uploads, replaces, sells out and deactivates a dish with student updates", async ({ page }) => {
  test.skip(process.env.CAMPUS_VERIFY_STORAGE !== "true", "Set CAMPUS_VERIFY_STORAGE=true to exercise the real Supabase bucket.");
  const outlet = "campus-brew-cafe";
  const name = "Menu QA " + randomUUID().slice(0, 8);
  const switchTo = async (id: string) => {
    const response = await page.request.post("/api/campus", { data: { action: "scenario", id } });
    expect(response.ok()).toBe(true);
  };
  const photo = (format: "jpeg" | "png" | "webp", background: string) => sharp({ create: {
    width: 120, height: 85, channels: 3, background,
  } }).toFormat(format).toBuffer();

  await page.request.get("/api/campus");
  await switchTo("owner:" + outlet);
  await page.goto("/#partner");
  await page.getByRole("button", { name: "Menu & stock" }).click();
  await page.getByText("Add a dish", { exact: true }).click();
  const create = page.locator("details").filter({ has: page.getByText("Add a dish", { exact: true }) });
  await create.getByLabel("Dish name").fill(name);
  await create.getByLabel("Food category").fill("Cafe specials");
  await create.getByLabel("Description").fill("Freshly prepared on campus.");
  await create.getByLabel("Selling price ₹").fill("120");
  await create.getByLabel("Discounted price").fill("95");
  await create.getByLabel("Available quantity").fill("5");
  await create.getByLabel("Food image upload").setInputFiles({ name: "menu.jpg", mimeType: "image/jpeg", buffer: await photo("jpeg", "#a65527") });
  await expect(create.getByAltText("Selected photo preview")).toBeVisible();
  await create.getByRole("button", { name: "Add dish" }).click();
  const item = page.getByRole("row", { name: new RegExp(name) });
  await expect(item).toContainText("₹95");
  const original = await item.locator("img").getAttribute("src");
  expect(original).toMatch(/\/campus-food-menu\/campus-brew-cafe\/.*\.webp$/);
  const stored = await page.request.get(original!);
  expect(stored.ok()).toBe(true);
  expect(stored.headers()["content-type"]).toContain("image/webp");

  await item.getByText("Edit dish", { exact: true }).click();
  await item.getByLabel("Selling price ₹").fill("130");
  await item.getByLabel("Discounted price").fill("105");
  await item.getByLabel("Availability").selectOption("Sold out");
  await item.getByLabel("Replace food image").setInputFiles({ name: "menu.png", mimeType: "image/png", buffer: await photo("png", "#17715b") });
  await item.getByRole("button", { name: "Save dish" }).click();
  await expect(item).toContainText("₹105");
  const replaced = await item.locator("img").first().getAttribute("src");
  expect(replaced).not.toBe(original);
  expect((await page.request.get(replaced!)).ok()).toBe(true);
  await page.reload();
  await page.getByRole("button", { name: "Menu & stock" }).click();
  await expect(item).toContainText("Sold out");

  await switchTo("student");
  await page.goto("/#outlet/" + outlet);
  await page.reload();
  const studentDish = page.locator(".menu-row").filter({ hasText: name });
  await expect(studentDish).toContainText("₹105");
  await expect(studentDish.getByRole("button", { name: "Add " + name })).toBeDisabled();
  await expect(studentDish.locator("img")).toHaveAttribute("src", replaced!);
  const foreign = await page.request.post("/api/campus", { data: {
    action: "addDish", outlet, name: "Unauthorized", group: "Snacks", mealCategory: "Snacks", price: 1, stock: 1,
  } });
  expect(foreign.status()).toBe(403);

  await switchTo("owner:" + outlet);
  await page.goto("/#partner");
  await page.reload();
  await page.getByRole("button", { name: "Menu & stock" }).click();
  await item.getByRole("button", { name: "Deactivate" }).click();
  await page.getByRole("button", { name: "Confirm deactivation" }).click();
  await expect(item).toContainText("Inactive");
  await switchTo("student");
  await page.goto("/#outlet/" + outlet);
  await page.reload();
  await expect(studentDish).toHaveCount(0);
});

test("menu rejects cross-outlet changes, fake images and invalid discounts", async ({ request }) => {
  await request.get("/api/campus");
  expect((await request.post("/api/campus", { data: { action: "scenario", id: "owner:campus-brew-cafe" } })).ok()).toBe(true);
  const dish = { action: "addDish", outlet: "campus-brew-cafe", name: "Invalid QA dish", group: "Snacks", mealCategory: "Snacks",
    diet: "Vegetarian", price: 100, stock: 2, availability: "Available" };
  expect((await request.post("/api/campus", { data: { ...dish, discountedPrice: 100 } })).status()).toBe(400);
  expect((await request.post("/api/campus", { data: { ...dish, outlet: "ghar-ka-swaad" } })).status()).toBe(403);
  const rejected = await request.post("/api/campus", { multipart: { ...dish, photoUpload: {
    name: "spoof.jpg", mimeType: "image/jpeg", buffer: Buffer.from("not an image"),
  } } });
  expect(rejected.status()).toBe(400);
  expect((await rejected.json()).message).toContain("decoded");
});
