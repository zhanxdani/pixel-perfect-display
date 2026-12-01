import { execFile } from "node:child_process";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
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

  // A release that never comes: waited for (here 1 s, not the deploy's 90), then a failure.
  const wrong = await smoke(APP_URL, {
    EXPECTED_RELEASE: "0000000",
    SMOKE_ATTEMPTS: "1",
    SMOKE_RELEASE_WAIT_MS: "1000",
  });
  expect(wrong.out).toContain('release "0000000" did not arrive in 1 s');
  expect(wrong.out).toContain('✗ /api/health — release "dev", expected "0000000"');
  expect(wrong.code).toBe(1);
});

// The stand behind a door that answers /api/health with the release before
// this one for `lagMs` — a deploy that has not reached the data centre yet.
async function lagging(lagMs: number) {
  const since = Date.now();
  const server = createServer((req, res) => {
    void (async () => {
      const upstream = await fetch(`${APP_URL}${req.url ?? "/"}`, { redirect: "manual" });
      let body = Buffer.from(await upstream.arrayBuffer());
      if (req.url === "/api/health" && Date.now() - since < lagMs) {
        body = Buffer.from(JSON.stringify({ ...JSON.parse(body.toString()), release: "before" }));
      }
      const headers: Record<string, string> = {};
      for (const name of ["content-type", "cache-control", "location", "retry-after"]) {
        const value = upstream.headers.get(name);
        if (value) headers[name] = value;
      }
      for (const name of ["content-security-policy", "x-content-type-options"]) {
        const value = upstream.headers.get(name);
        if (value) headers[name] = value;
      }
      res.writeHead(upstream.status, headers).end(body);
    })().catch(() => res.writeHead(502).end());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, server };
}

test("scripts/smoke.mjs waits for the new release instead of failing on the one before it", async () => {
  test.setTimeout(300_000);
  // Longer than both rounds with their pause (SMOKE_PAUSE_MS=500): without the
  // wait this is a failed smoke test and a rollback of a good deploy.
  const door = await lagging(4000);
  try {
    const late = await smoke(door.url, { EXPECTED_RELEASE: "dev", SMOKE_RELEASE_WAIT_MS: "30000" });
    expect(late.out).toContain('/api/health still reports release "before"');
    expect(late.out).toContain("Round 1 of 2");
    expect(late.out).not.toContain("Round 2 of 2");
    expect(late.out).toContain("Smoke test passed");
    expect(late.code).toBe(0);
  } finally {
    door.server.close();
  }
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
