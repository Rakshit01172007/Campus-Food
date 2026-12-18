import { expect, test } from "@playwright/test";
import { randomBytes, randomInt } from "node:crypto";
import type { Snapshot } from "../lib/model";

test("auth gate, signup code, recovery and reload", async ({ page }) => {
  const actual = await page.request.get("/api/campus").then(response => response.json()) as { state: Snapshot };
  const guest = { ...actual.state, demo: false, authReady: true, actor: null };
  const member = { ...guest, actor: actual.state.actor };
  const email = "campus-auth@example.test";
  const initialPassword = randomBytes(18).toString("base64url");
  const newPassword = randomBytes(18).toString("base64url");
  const code = String(randomInt(100000, 1000000));
  const wrongCode = String((Number(code) + 1) % 1000000).padStart(6, "0");
  const resetToken = randomBytes(30).toString("base64url");
  let signedIn = false;
  let activePassword = initialPassword;
  await page.route("**/api/campus", async route => {
    const action = route.request().postDataJSON();
    if (!action) return route.fulfill({ json: { state: signedIn ? member : guest } });
    const ok = (message?: string, resendAfter?: number) =>
      route.fulfill({ json: { state: signedIn ? member : guest, message, resendAfter } });
    const deny = (message: string) => route.fulfill({ status: 400, json: { message } });
    switch (action.action) {
      case "authSignup":
        if (action.email !== email || action.password !== initialPassword) return deny("Invalid signup.");
        return ok(undefined, 60);
      case "authVerify":
        if (action.code !== code || action.email !== email || action.password !== initialPassword) return deny("That code is incorrect or expired.");
        signedIn = true;
        return ok();
      case "signOut":
        signedIn = false;
        return ok();
      case "authLogin":
        if (action.email !== email || action.password !== activePassword) return deny("Email or password is incorrect.");
        signedIn = true;
        return ok();
      case "authForgot":
        return ok("A password reset link will arrive shortly.");
      case "authReset":
        if (action.tokenHash !== resetToken) return deny("This reset link is invalid.");
        activePassword = action.password;
        signedIn = false;
        return ok("Password updated.");
      default:
        return deny("Unexpected account action.");
    }
  });

  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/#admin");
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Food services" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: /Cart,/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Forgot password?" })).toBeVisible();
  expect(await page.locator("body").evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(375);

  await page.getByRole("button", { name: "Sign Up", exact: true }).click();
  await expect(page.getByRole("button", { name: "Forgot password?" })).toHaveCount(0);
  await page.getByLabel("Full name").fill("Campus Auth Test");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(initialPassword);
  await page.getByRole("button", { name: "Send verification code" }).click();
  await expect(page.getByRole("heading", { name: "Check your inbox" })).toBeVisible();
  await expect(page.getByRole("button", { name: /Resend in/ })).toBeDisabled();
  await page.getByLabel("Verification code").fill(wrongCode);
  await page.getByRole("button", { name: "Verify and sign up" }).click();
  await expect(page.getByRole("main").getByRole("alert")).toHaveText("That code is incorrect or expired.");
  await page.getByLabel("Verification code").fill(code);
  await page.getByRole("button", { name: "Verify and sign up" }).click();
  await expect(page.getByRole("navigation", { name: "Food services" })).toBeVisible();
  expect(new URL(page.url()).hash).toBe("");
  await page.reload();
  await expect(page.getByRole("navigation", { name: "Food services" })).toBeVisible();

  await page.getByRole("link", { name: /Profile for/ }).click();
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await page.getByRole("button", { name: "Forgot password?" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send reset link" }).click();
  await expect(page.getByRole("status")).toHaveText("A password reset link will arrive shortly.");
  await page.goto("/#profile/reset?token_hash=" + resetToken);
  await expect(page.getByRole("heading", { name: "Choose a new password" })).toBeVisible();
  await page.getByLabel("New password", { exact: true }).fill(newPassword);
  await page.getByRole("button", { name: "Update password" }).click();
  await expect(page.getByRole("heading", { name: "Welcome back" })).toBeVisible();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(newPassword);
  await page.getByRole("button", { name: "Log in", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Food services" })).toBeVisible();
});
