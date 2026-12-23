// The APNs request builder of push-notify (supabase/functions/_shared/apns.ts,
// docs/push.md, «Приложение iOS») with a key made here: the provider token
// verifies with the key's public half, the request is what Apple documents,
// its answers are read the right way. Nothing is sent to Apple.
//
//   node --test e2e/support/apns.test.mjs      (Node 22: imports the TypeScript as it is)
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  APNS_TOPIC,
  apnsAuth,
  apnsConfig,
  apnsJwt,
  apnsRoute,
  apnsThread,
  apnsVerdict,
  buildApnsRequest,
  p8Bytes,
  sendApns,
} from "../../supabase/functions/_shared/apns.ts";

const TOKEN = "ab".repeat(32);
const BOOKING = "7e100000-0000-4000-8000-000000000001";

/** A P-256 key pair as Apple's .p8 file holds one. */
async function fakeKey() {
  const pair = await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, true, [
    "sign",
    "verify",
  ]);
  const der = Buffer.from(await crypto.subtle.exportKey("pkcs8", pair.privateKey));
  const lines = der
    .toString("base64")
    .match(/.{1,64}/g)
    .join("\n");
  return {
    p8: `-----BEGIN PRIVATE KEY-----\n${lines}\n-----END PRIVATE KEY-----\n`,
    publicKey: pair.publicKey,
  };
}
const config = (p8) => ({
  keyP8: p8,
  keyId: "KEY1234567",
  teamId: "TEAM123456",
  topic: APNS_TOPIC,
});
const part = (jwt, i) => JSON.parse(Buffer.from(jwt.split(".")[i], "base64url").toString("utf8"));
const message = (over = {}) => ({
  id: "n-1",
  kind: "chat_message",
  title: "Новое сообщение по заявке",
  body: "Айжан · «Ала-Арча»",
  path: "/account/bookings?chat=" + BOOKING,
  data: { booking_id: BOOKING, to_role: "tourist" },
  ttl: 6 * 3600,
  urgent: true,
  ...over,
});

test("the secrets: all three or «not configured»", () => {
  const env = (values) => (name) => values[name] ?? "";
  assert.equal(apnsConfig(env({})), null);
  assert.equal(apnsConfig(env({ APNS_KEY_P8: "x", APNS_KEY_ID: "k" })), null);
  assert.deepEqual(apnsConfig(env({ APNS_KEY_P8: " x ", APNS_KEY_ID: "k", APNS_TEAM_ID: "t" })), {
    keyP8: "x",
    keyId: "k",
    teamId: "t",
    topic: "com.tourricon.app",
  });
  assert.equal(
    apnsConfig(env({ APNS_KEY_P8: "x", APNS_KEY_ID: "k", APNS_TEAM_ID: "t", APNS_TOPIC: "a.b" }))
      .topic,
    "a.b",
  );
});

test("the provider token: ES256, the key's id, the team, a signature the public key accepts", async () => {
  const { p8, publicKey } = await fakeKey();
  const jwt = await apnsJwt(config(p8), 1_800_000_000.7);
  assert.deepEqual(part(jwt, 0), { alg: "ES256", kid: "KEY1234567" });
  assert.deepEqual(part(jwt, 1), { iss: "TEAM123456", iat: 1_800_000_000 });
  const [head, claims, signature] = jwt.split(".");
  const raw = Buffer.from(signature, "base64url");
  assert.equal(raw.length, 64, "r‖s, not DER");
  assert.ok(
    await crypto.subtle.verify(
      { name: "ECDSA", hash: "SHA-256" },
      publicKey,
      raw,
      new TextEncoder().encode(`${head}.${claims}`),
    ),
  );
});

test("the key as a secret holds it: with «\\n» typed out, or the base64 alone", async () => {
  const { p8 } = await fakeKey();
  const der = p8Bytes(p8);
  assert.deepEqual(p8Bytes(p8.replace(/\n/g, "\\n")), der);
  assert.deepEqual(p8Bytes(p8.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "")), der);
  await assert.doesNotReject(apnsJwt(config(p8.replace(/\n/g, "\\n")), 1));
  await assert.rejects(apnsJwt(config("not a key"), 1));
});

test("the token is made once and again after 40 minutes", async () => {
  const { p8 } = await fakeKey();
  let now = 1_800_000_000;
  const token = apnsAuth(config(p8), () => now);
  const first = await token();
  now += 39 * 60;
  assert.equal(await token(), first);
  now += 2 * 60;
  const second = await token();
  assert.notEqual(second, first);
  assert.equal(part(second, 1).iat, 1_800_000_000 + 41 * 60);
});

test("the request: host by environment, headers, a payload with the route", () => {
  const c = config("unused");
  const r = buildApnsRequest(
    c,
    "JWT",
    { token: TOKEN, environment: "production" },
    message(),
    1000,
  );
  assert.equal(r.url, `https://api.push.apple.com/3/device/${TOKEN}`);
  assert.deepEqual(r.headers, {
    authorization: "bearer JWT",
    "apns-topic": "com.tourricon.app",
    "apns-push-type": "alert",
    "apns-priority": "10",
    "apns-expiration": String(1000 + 6 * 3600),
    "content-type": "application/json",
    "apns-collapse-id": `chat:${BOOKING}`,
  });
  assert.deepEqual(JSON.parse(r.body), {
    aps: {
      alert: { title: "Новое сообщение по заявке", body: "Айжан · «Ала-Арча»" },
      sound: "default",
      "thread-id": `chat:${BOOKING}`,
    },
    id: "n-1",
    kind: "chat_message",
    route: { name: "chat", booking_id: BOOKING, role: "tourist" },
    path: "/account/bookings?chat=" + BOOKING,
  });

  const sandbox = buildApnsRequest(
    c,
    "JWT",
    { token: TOKEN, environment: "sandbox" },
    message({ kind: "xp", data: { event: "achievement_unlocked" }, urgent: false, ttl: 60 }),
    1000,
  );
  assert.equal(sandbox.url, `https://api.sandbox.push.apple.com/3/device/${TOKEN}`);
  assert.equal(sandbox.headers["apns-priority"], "5");
  assert.equal(sandbox.headers["apns-collapse-id"], undefined);
  assert.equal(JSON.parse(sandbox.body).aps["thread-id"], "xp");
});

test("a token that is not hex never reaches the address", () => {
  for (const token of ["", "abc", `${TOKEN}/../x`, TOKEN.toUpperCase(), `${TOKEN}?a=1`]) {
    assert.throws(() =>
      buildApnsRequest(config("x"), "JWT", { token, environment: "production" }, message(), 1),
    );
  }
});

test("a payload over 4096 bytes loses text, not the notification", () => {
  const r = buildApnsRequest(
    config("x"),
    "JWT",
    { token: TOKEN, environment: "production" },
    message({ body: "я".repeat(5000) }),
    1,
  );
  assert.ok(new TextEncoder().encode(r.body).length <= 4096);
  const payload = JSON.parse(r.body);
  assert.ok(payload.aps.alert.body.endsWith("…"));
  assert.equal(payload.route.name, "chat");
});

test("the route of each kind", () => {
  assert.deepEqual(apnsRoute("booking_new", { booking_id: BOOKING }), {
    name: "organizer_booking",
    booking_id: BOOKING,
  });
  for (const kind of ["booking_accepted", "booking_rejected", "booking_cancelled"]) {
    assert.deepEqual(apnsRoute(kind, { booking_id: BOOKING }), {
      name: "booking",
      booking_id: BOOKING,
    });
  }
  assert.deepEqual(apnsRoute("chat_message", { booking_id: BOOKING, to_role: "organizer" }), {
    name: "chat",
    booking_id: BOOKING,
    role: "organizer",
  });
  assert.deepEqual(apnsRoute("seat_free", { slug: "ala-archa", departure_id: "d1" }), {
    name: "tour",
    slug: "ala-archa",
    departure_id: "d1",
  });
  assert.deepEqual(apnsRoute("seat_free", { slug: "ala-archa" }), {
    name: "tour",
    slug: "ala-archa",
  });
  assert.deepEqual(apnsRoute("xp", { event: "league_up" }), { name: "xp" });
  assert.deepEqual(apnsRoute("xp", { event: "battle_place" }), { name: "battle" });
  assert.deepEqual(apnsRoute("xp", { event: "season_result" }), { name: "battle" });
  assert.deepEqual(apnsRoute("test", {}), { name: "settings" });
  // A row queued before the migration has no id: the app opens the page.
  assert.deepEqual(apnsRoute("booking_accepted", {}), { name: "web" });
  assert.deepEqual(apnsRoute("something_new", {}), { name: "web" });

  assert.equal(
    apnsThread("booking_accepted", { name: "booking", booking_id: BOOKING }),
    `booking:${BOOKING}`,
  );
  assert.equal(apnsThread("seat_free", { name: "tour", slug: "ala-archa" }), "tour:ala-archa");
  assert.equal(apnsThread("booking_accepted", { name: "web" }), "booking_accepted");
  // Android puts a notice in place of another with the same thread: two stays are two notices.
  assert.equal(
    apnsThread("hotel_request_status", { name: "web" }, { request_id: "r1", status: "accepted" }),
    "stay:r1",
  );
});

test("Apple's answers: delivered, the device is gone, our key is refused, try again", () => {
  assert.equal(apnsVerdict(200, null), "ok");
  assert.equal(apnsVerdict(410, "Unregistered"), "gone");
  assert.equal(apnsVerdict(410, "ExpiredToken"), "gone");
  assert.equal(apnsVerdict(400, "BadDeviceToken"), "gone");
  assert.equal(apnsVerdict(400, "DeviceTokenNotForTopic"), "gone");
  assert.equal(apnsVerdict(403, "InvalidProviderToken"), "provider");
  assert.equal(apnsVerdict(403, "ExpiredProviderToken"), "provider");
  assert.equal(apnsVerdict(403, null), "provider");
  assert.equal(apnsVerdict(400, "TopicDisallowed"), "provider");
  assert.equal(apnsVerdict(429, "TooManyProviderTokenUpdates"), "provider");
  assert.equal(apnsVerdict(400, "PayloadTooLarge"), "failed");
  assert.equal(apnsVerdict(429, "TooManyRequests"), "failed");
  assert.equal(apnsVerdict(503, "ServiceUnavailable"), "failed");
  assert.equal(apnsVerdict(0, null), "failed");
});

test("sending: the request as built, the reason out of Apple's JSON, no answer is status 0", async () => {
  const request = buildApnsRequest(
    config("x"),
    "JWT",
    { token: TOKEN, environment: "production" },
    message(),
    1,
  );
  const calls = [];
  const answer = (status, body) => async (url, init) => {
    calls.push({ url, init });
    return new Response(body, { status });
  };

  assert.deepEqual(await sendApns(request, 1000, answer(200, null)), {
    status: 200,
    reason: null,
    error: null,
  });
  assert.equal(calls[0].url, request.url);
  assert.equal(calls[0].init.method, "POST");
  assert.equal(calls[0].init.body, request.body);
  assert.equal(calls[0].init.headers["apns-topic"], "com.tourricon.app");

  assert.deepEqual(
    await sendApns(request, 1000, answer(410, '{"reason":"Unregistered","timestamp":1}')),
    {
      status: 410,
      reason: "Unregistered",
      error: "apns 410 Unregistered",
    },
  );
  assert.deepEqual(await sendApns(request, 1000, answer(502, "<html>bad gateway</html>")), {
    status: 502,
    reason: null,
    error: "apns 502",
  });
  const down = await sendApns(request, 1000, async () => {
    throw new Error("connection refused");
  });
  assert.deepEqual(down, { status: 0, reason: null, error: "apns: connection refused" });
});
