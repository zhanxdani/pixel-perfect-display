import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

// The smoke test after a deploy (docs/deploy.md, «Smoke-тест и откат»):
// /api/health and scripts/smoke.mjs itself, run against the stand as the
// Deploy workflow runs it against https://tourricon.com.

const SMOKE = fileURLToPath(new URL("../scripts/smoke.mjs", import.meta.url));
const APP_URL = process.env["E2E_APP_URL"] ?? "http://127.0.0.1:5188";

function smoke(url: string, env: Record<string, string> = {}) {
  return new Promise<{ code: number; out: string }>((resolve) => {
    execFile(
      process.execPath,
      [SMOKE, url],
      {
        // The dev server compiles a page on its first visit: more than a deploy's 15 s.
        env: { ...process.env, SMOKE_PAUSE_MS: "500", SMOKE_TIMEOUT_MS: "60000", ...env },
        timeout: 280_000,
      },
      (error, stdout, stderr) =>
        resolve({ code: error ? Number(error.code ?? 1) : 0, out: `${stdout}${stderr}` }),
    );
  });
}

test("/api/health: the release, the time and the database, never cached", async ({ request }) => {
  const res = await request.get("/api/health");
  expect(res.status()).toBe(200);
  expect(res.headers()["cache-control"]).toBe("no-store");
  const body = await res.json();
  // The stand is built without VITE_RELEASE (src/lib/release.ts).
  expect(body).toMatchObject({ release: "dev", db: "ok" });
  expect(Date.parse(body.time)).not.toBeNaN();
});

test("scripts/smoke.mjs passes on the stand and checks the release it is told", async () => {
  test.setTimeout(300_000);
  const ok = await smoke(APP_URL, { EXPECTED_RELEASE: "dev" });
  expect(ok.out).toContain("Smoke test passed");
  expect(ok.out).toMatch(/✓ first tour \/tours\/\S+/);
  expect(ok.code).toBe(0);

  const wrong = await smoke(APP_URL, { EXPECTED_RELEASE: "0000000", SMOKE_ATTEMPTS: "1" });
  expect(wrong.out).toContain('✗ /api/health — release "dev", expected "0000000"');
  expect(wrong.code).toBe(1);
});

test("scripts/smoke.mjs fails clearly when nothing answers, and without an address", async () => {
  const dead = await smoke("http://127.0.0.1:59999", { SMOKE_ATTEMPTS: "1" });
  expect(dead.out).toContain("The site does not answer at http://127.0.0.1:59999");
  expect(dead.code).toBe(1);

  const none = await new Promise<number>((resolve) =>
    execFile(process.execPath, [SMOKE], (error) => resolve(error ? Number(error.code) : 0)),
  );
  expect(none).toBe(2);
});
