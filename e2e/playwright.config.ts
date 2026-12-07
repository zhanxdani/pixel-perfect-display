import { defineConfig } from "@playwright/test";

// Started by run.sh, which brings up the database, PostgREST, the local
// Supabase stand-in and the app first.
// run.sh runs every spec file alone, on a database of its own (README.md, «Своя
// база у каждого файла»): E2E_FILE is the file of this run, E2E_REPORT where
// run.sh reads how it went.
const file = process.env["E2E_FILE"];
const report = process.env["E2E_REPORT"];
// In the workflows a failed test gets a second try, and only that try is
// traced: a trace of every test costs the runner a good part of its time. A
// test that passes at the second try is flaky — run.sh names it, the full run
// writes it down (docs/testing.md, «Нестабильные тесты»); one that fails twice
// fails the run. On a developer's machine: no second try, a trace at once.
const ci = !!process.env["CI"];

export default defineConfig({
  testDir: ".",
  testMatch: file
    ? new RegExp(`(^|[\\\\/])${file.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`)
    : /.*\.spec\.ts$/,
  // One database for the file: its scenarios run one after another.
  workers: 1,
  fullyParallel: false,
  timeout: 90_000,
  retries: ci ? 1 : 0,
  // A file where everything fails says so with its first tests.
  maxFailures: ci ? 5 : 0,
  expect: { timeout: 15_000 },
  reporter: report ? [["list"], ["json", { outputFile: report }]] : [["list"]],
  use: {
    baseURL: process.env["E2E_APP_URL"] ?? "http://127.0.0.1:5188",
    locale: "ru-RU",
    timezoneId: "Asia/Bishkek",
    viewport: { width: 1280, height: 900 },
    trace: ci ? "on-first-retry" : "retain-on-failure",
    screenshot: "only-on-failure",
  },
  // run.sh picks «chromium» unless the command line names a project, so
  // «webkit» runs only when asked for: `./run.sh --project=webkit …` — by hand,
  // and in the full run for the specs of webkit-specs.txt
  // (.github/workflows/full-run.yml).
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
