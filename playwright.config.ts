import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
import { join } from "node:path";

const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const reportDir = process.env.CAMPUS_SCREENSHOT_DIR;
const port = process.env.CAMPUS_TEST_PORT || "3174";
const baseURL = `http://127.0.0.1:${port}`;

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  timeout: 65_000,
  reporter: "list",
  use: {
    baseURL,
    launchOptions: existsSync(chrome) ? { executablePath: chrome } : undefined,
    screenshot: "only-on-failure",
  },
  outputDir: reportDir ? join(reportDir, "test-results") : "test-results",
  webServer: {
    command: `node node_modules/next/dist/bin/next dev --webpack --hostname 127.0.0.1 --port ${port}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { CAMPUS_DEMO_DIR: join(process.cwd(), ".campus-demo", "playwright"), CAMPUS_DEMO_ENABLED: "true", CAMPUS_PAYMENT_MODE: "simulate", CAMPUS_TEST_BUILD: "true" },
  },
});
