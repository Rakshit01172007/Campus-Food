import { defineConfig } from "@playwright/test";
import { existsSync } from "node:fs";
import { join } from "node:path";

const chrome = "C:/Program Files/Google/Chrome/Application/chrome.exe";
const reportDir = process.env.CAMPUS_SCREENSHOT_DIR;

export default defineConfig({
  testDir: "./tests",
  workers: 1,
  timeout: 65_000,
  reporter: "list",
  use: {
    baseURL: "http://127.0.0.1:3174",
    launchOptions: existsSync(chrome) ? { executablePath: chrome } : undefined,
    screenshot: "only-on-failure",
  },
  outputDir: reportDir ? join(reportDir, "test-results") : "test-results",
  webServer: {
    command: "npm run dev -- --hostname 127.0.0.1 --port 3174",
    url: "http://127.0.0.1:3174",
    timeout: 120_000,
    env: { CAMPUS_DEMO_DIR: join(process.cwd(), ".campus-demo", "playwright"), CAMPUS_DEMO_ENABLED: "true", CAMPUS_PAYMENT_MODE: "simulate", CAMPUS_TEST_BUILD: "true" },
  },
});
