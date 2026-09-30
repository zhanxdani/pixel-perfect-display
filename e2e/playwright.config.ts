import { defineConfig } from "@playwright/test";

// Started by run.sh, which brings up the database, PostgREST, the local
// Supabase stand-in and the app first.
export default defineConfig({
  testDir: ".",
  testMatch: /.*\.spec\.ts$/,
  // One shared database: the scenarios run one after another.
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: {
    baseURL: process.env["E2E_APP_URL"] ?? "http://127.0.0.1:5188",
    locale: "ru-RU",
    timezoneId: "Asia/Bishkek",
    viewport: { width: 1280, height: 900 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    ...(process.env["E2E_CHROMIUM"]
      ? { launchOptions: { executablePath: process.env["E2E_CHROMIUM"] } }
      : {}),
  },
});
