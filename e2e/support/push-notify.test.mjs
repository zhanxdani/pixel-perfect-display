// What push-notify (supabase/functions/push-notify/index.ts, docs/push.md) does
// with the outbox when Google fails: the function itself, with a stand-in for
// the database and for Google. The e2e stand has no Firebase key, so the specs
// see only «not configured» (push-notify.spec.ts, 7). Nothing leaves here.
//
//   node --test e2e/support/push-notify.test.mjs      (Node 22: imports the TypeScript as it is)
import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { register } from "node:module";
import { test } from "node:test";

register("./npm-specifiers.mjs", import.meta.url);

const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const env = {
  SUPABASE_URL: "https://db.test",
  SUPABASE_SERVICE_ROLE_KEY: "service",
  FCM_SERVICE_ACCOUNT: JSON.stringify({
    project_id: "tourricon-test",
    client_email: "push@tourricon-test.iam.gserviceaccount.com",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
  }),
};
let handler;
globalThis.Deno = { env: { get: (name) => env[name] }, serve: (h) => (handler = h) };

/** Google: how it answers a request for the token, and for a phone. */
let google = {};
let outbox = [];
let calls = [];
globalThis.fetch = async (url, init) => {
  const { host, pathname } = new URL(url);
  const body = init.body ? String(init.body) : "";
  if (host === "db.test") {
    const fn = pathname.split("/").at(-1);
    if (fn === "push_notifications_claim") return Response.json(outbox.splice(0));
    calls.push({ fn, ...JSON.parse(body || "{}") });
    return Response.json(fn === "push_device_report" ? "ok" : null);
  }
  const answer = host === "oauth2.googleapis.com" ? google.token : google.phone;
  calls.push({ fn: host });
  if (!answer) throw new TypeError("connection refused");
  return Response.json(answer[1], { status: answer[0] });
};
await import("../../supabase/functions/push-notify/index.ts");

const job = (id, phones) => ({
  id,
  kind: "booking_accepted",
  data: { tour: { ru: "Ала-Куль" }, booking_id: "b1", path: "/account/bookings" },
  subscriptions: [],
  devices: [],
  android: phones.map((phone) => ({ id: phone, token: `fid-${phone}`, lang: "ru" })),
});

/** One run: its report, what became of each notification, what the card in the admin is told. */
async function run(...jobs) {
  outbox = jobs;
  calls = [];
  const answer = await handler(
    new Request("https://db.test/functions/v1/push-notify", {
      method: "POST",
      headers: { authorization: "Bearer service" },
    }),
  );
  assert.equal(answer.status, 200);
  const of = (fn) => calls.filter((c) => c.fn === fn);
  return {
    report: await answer.json(),
    marks: of("push_notifications_mark").map(({ p_id, p_ok, p_final, p_error }) =>
      p_ok ? [p_id, "sent"] : [p_id, p_final ? "over" : "again", p_error],
    ),
    phonesBlamed: of("push_device_report").length,
    tokensAsked: of("oauth2.googleapis.com").length,
    card: of("push_fcm_report")[0].p_error,
  };
}

test("Google gives no token for a moment: every notification waits for the next run", async () => {
  for (const [token, error] of [
    [[503, {}], "fcm: token 503"],
    [[429, {}], "fcm: token 429"],
    [null, "fcm: connection refused"],
  ]) {
    google = { token };
    const got = await run(job("n1", ["p1", "p2"]), job("n2", ["p3"]));
    assert.deepEqual(got.marks, [
      ["n1", "again", error],
      ["n2", "again", error],
    ]);
    // Google is not asked again for each phone, and no phone is blamed.
    assert.equal(got.tokensAsked, 1);
    assert.equal(got.phonesBlamed, 0);
    // The card speaks of the key («Google не принял ключ»): this is not about it.
    assert.equal(got.card, null);
    assert.equal(got.report.fcm, error);
  }
});

test("Google refuses the key: nothing to wait for, and the card says so", async () => {
  google = { token: [400, { error: "invalid_grant" }] };
  const got = await run(job("n1", ["p1"]), job("n2", ["p2"]));
  const error = "fcm: token 400 invalid_grant";
  assert.deepEqual(got.marks, [
    ["n1", "over", error],
    ["n2", "over", error],
  ]);
  assert.equal(got.tokensAsked, 1);
  assert.equal(got.card, error);
});

test("the next run sends what waited", async () => {
  google = { token: [200, { access_token: "ya29", expires_in: 3600 }], phone: [200, {}] };
  const got = await run(job("n1", ["p1", "p2"]));
  assert.deepEqual(got.marks, [["n1", "sent"]]);
  assert.equal(got.report.fcm, "ok");
});
