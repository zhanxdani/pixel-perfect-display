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
  },
  // run.sh picks «chromium» unless the command line names a project, so
  // «webkit» runs only when asked for: `./run.sh --project=webkit …` — by hand,
  // and every night for the specs of webkit-specs.txt
  // (.github/workflows/nightly-webkit.yml).
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        ...(process.env["E2E_CHROMIUM"]
          ? { launchOptions: { executablePath: process.env["E2E_CHROMIUM"] } }
          : {}),
      },
    },
    // The engine of Telegram's Mini App on iPhone and of every iPhone browser.
    // The specs keep their own phone sizes; only the engine changes.
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
