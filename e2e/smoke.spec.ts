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
  expect(wrong.out).toContain('release "0000000" did not settle in 1 s');
  expect(wrong.out).toContain('✗ /api/health — release "dev", expected "0000000"');
  expect(wrong.code).toBe(1);
});

/** What the door does with the n-th request for /api/health (from 0). */
type HealthAnswer = "upstream" | "before" | "not json" | "drop";

// The stand behind a door that changes the answers of /api/health — a deploy
// that has not reached the data centre yet, or Cloudflare switching versions.
async function door(health: (n: number, elapsedMs: number) => HealthAnswer) {
  const since = Date.now();
  let healthRequests = 0;
  const server = createServer((req, res) => {
    void (async () => {
      const answer =
        req.url === "/api/health" ? health(healthRequests++, Date.now() - since) : "upstream";
      if (answer === "drop") {
        req.socket.destroy();
        return;
      }
      if (answer === "not json") {
        res.writeHead(502, { "content-type": "text/html" }).end("<h1>Bad gateway</h1>");
        return;
      }
      const upstream = await fetch(`${APP_URL}${req.url ?? "/"}`, { redirect: "manual" });
      let body = Buffer.from(await upstream.arrayBuffer());
      if (answer === "before") {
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
  const late = await door((_, elapsedMs) => (elapsedMs < 4000 ? "before" : "upstream"));
  try {
    const run = await smoke(late.url, { EXPECTED_RELEASE: "dev", SMOKE_RELEASE_WAIT_MS: "30000" });
    expect(run.out).toContain('/api/health still reports release "before"');
    expect(run.out).toContain("Round 1 of 2");
    expect(run.out).not.toContain("Round 2 of 2");
    expect(run.out).toContain("Smoke test passed");
    expect(run.code).toBe(0);
  } finally {
    late.server.close();
  }
});

test("scripts/smoke.mjs keeps waiting through a missed or non-JSON answer while versions switch", async () => {
  test.setTimeout(300_000);
  // As in Deploy of 993068d (01.12.2026): the release before, an answer that
  // is not JSON, no answer, the release before again, then the new one. The
  // wait used to end on the second answer, and both rounds saw "before".
  const answers: HealthAnswer[] = ["before", "not json", "drop", "before"];
  const switching = await door((n) => answers[n] ?? "upstream");
  try {
    const run = await smoke(switching.url, {
      EXPECTED_RELEASE: "dev",
      SMOKE_RELEASE_WAIT_MS: "30000",
    });
    expect(run.out).toContain("Smoke test passed");
    expect(run.out).not.toContain("Round 2 of 2");
    expect(run.code).toBe(0);
    expect(run.out).toContain('/api/health still reports release "before"');
    expect(run.out).toContain("/api/health: status 502, not JSON");
    expect(run.out).toContain("/api/health: no answer");
    expect(run.out).toContain('release "dev": 5 answers in a row');
  } finally {
    switching.server.close();
  }
});

test("scripts/smoke.mjs does not take one answer of the new release for the end of the switch", async () => {
  test.setTimeout(300_000);
  // As in Deploy of 4f32d79 (01.12.2026): the new release answered once, then
  // the release before again, and both rounds saw "before".
  const answers: HealthAnswer[] = ["before", "upstream", "before", "before"];
  const mixed = await door((n) => answers[n] ?? "upstream");
  try {
    const run = await smoke(mixed.url, { EXPECTED_RELEASE: "dev", SMOKE_RELEASE_WAIT_MS: "40000" });
    expect(run.out).toContain("Smoke test passed");
    expect(run.out).not.toContain("Round 2 of 2");
    expect(run.code).toBe(0);
    expect(run.out).toMatch(/\/api\/health: release "dev"\n {2}\/api\/health: release "before"/);
    expect(run.out).toContain('release "dev": 5 answers in a row');
  } finally {
    mixed.server.close();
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
