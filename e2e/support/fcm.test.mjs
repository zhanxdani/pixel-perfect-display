// The Firebase request builder of push-notify (supabase/functions/_shared/fcm.ts,
// docs/push.md, «Приложение Android») with a key made here: the signed request
// for a token verifies with the key's public half, the message is what Google
// documents, its answers are read the right way. Nothing is sent to Google.
//
//   node --test e2e/support/fcm.test.mjs      (Node 22: imports the TypeScript as it is)
import assert from "node:assert/strict";
import { generateKeyPairSync, verify } from "node:crypto";
import { test } from "node:test";
import {
  FcmKeyError,
  buildFcmRequest,
  fcmAuth,
  fcmConfig,
  fcmVerdict,
  sendFcm,
} from "../../supabase/functions/_shared/fcm.ts";
import { apnsThread } from "../../supabase/functions/_shared/apns.ts";

const FID = "dQw4w9_gXcQ-Ab00000001";
const BOOKING = "7e100000-0000-4000-8000-000000000001";
const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });

/** A service account's file as Google gives it. */
const file = (over = {}) =>
  JSON.stringify({
    type: "service_account",
    project_id: "tourricon-test",
    private_key_id: "abc",
    private_key: privateKey.export({ type: "pkcs8", format: "pem" }),
    client_email: "push@tourricon-test.iam.gserviceaccount.com",
    ...over,
  });
const env = (value) => (name) => (name === "FCM_SERVICE_ACCOUNT" ? value : "");
const config = fcmConfig(env(file()));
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
/** Google's side: answers in turn, and what it was asked. */
function google(...answers) {
  const calls = [];
  const fetcher = async (url, init) => {
    calls.push({ url, init });
    const [status, body] = answers[Math.min(calls.length, answers.length) - 1];
    return new Response(typeof body === "string" ? body : JSON.stringify(body), { status });
  };
  return { calls, fetcher };
}

test("the secret: the file's text, or «not configured»", () => {
  assert.equal(fcmConfig(env("")), null);
  assert.equal(fcmConfig(env("  ")), null);
  assert.equal(config.projectId, "tourricon-test");
  assert.equal(config.clientEmail, "push@tourricon-test.iam.gserviceaccount.com");
  assert.ok(config.privateKey.startsWith("-----BEGIN PRIVATE KEY-----"));
});

test("a secret that is not such a file: configured, and the run says what is wrong", async () => {
  for (const text of ["AIzaSy", "null", "[]", '{"project_id": 5}', file({ private_key: "" })]) {
    const token = fcmAuth(fcmConfig(env(text)), 1000, () => assert.fail("nothing is asked"));
    await assert.rejects(token(), /not the JSON file of a service account/);
  }
});

test("the access token: signed by the key, asked for once an hour", async () => {
  let now = 1_800_000_000.7;
  const { calls, fetcher } = google([200, { access_token: "ya29.first", expires_in: 3599 }]);
  const token = fcmAuth(config, 1000, fetcher, () => now);
  assert.equal(await token(), "ya29.first");
  assert.equal(calls[0].url, "https://oauth2.googleapis.com/token");
  const form = new URLSearchParams(calls[0].init.body);
  assert.equal(form.get("grant_type"), "urn:ietf:params:oauth:grant-type:jwt-bearer");
  const [head, claims, signature] = form.get("assertion").split(".");
  const read = (part) => JSON.parse(Buffer.from(part, "base64url").toString("utf8"));
  assert.deepEqual(read(head), { alg: "RS256", typ: "JWT" });
  assert.deepEqual(read(claims), {
    iss: "push@tourricon-test.iam.gserviceaccount.com",
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: 1_800_000_000,
    exp: 1_800_003_600,
  });
  assert.ok(
    verify(
      "RSA-SHA256",
      Buffer.from(`${head}.${claims}`),
      publicKey,
      Buffer.from(signature, "base64url"),
    ),
  );
  now += 54 * 60;
  await token();
  assert.equal(calls.length, 1, "kept");
  now += 2 * 60;
  await token();
  assert.equal(calls.length, 2, "asked for again before it ends");
});

test("Google gives no token: the reason, not the key", async () => {
  const { fetcher } = google([
    400,
    { error: "invalid_grant", error_description: "Invalid JWT Signature." },
  ]);
  await assert.rejects(fcmAuth(config, 1000, fetcher)(), {
    message: "token 400 invalid_grant Invalid JWT Signature.",
  });
  const page = google([502, "<html>bad gateway</html>"]);
  await assert.rejects(fcmAuth(config, 1000, page.fetcher)(), { message: "token 502" });
});

test("no token: a refused key is said once, a break at Google is tried again", async () => {
  const isRefusal = async (fetcher, text = file()) => {
    try {
      await fcmAuth(fcmConfig(env(text)), 1000, fetcher)();
    } catch (e) {
      return e instanceof FcmKeyError;
    }
    assert.fail("a token came");
  };
  const unasked = () => assert.fail("nothing is asked");
  for (const status of [400, 401, 403]) {
    const { fetcher } = google([status, { error: "invalid_grant" }]);
    assert.equal(await isRefusal(fetcher), true, String(status));
  }
  // The secret is not a key at all: nothing is asked, and asking again changes nothing.
  assert.equal(await isRefusal(unasked, file({ private_key: "" })), true);
  assert.equal(await isRefusal(unasked, file({ private_key: "abc" })), true);
  for (const status of [408, 429, 500, 502, 503]) {
    const { fetcher } = google([status, "<html>try later</html>"]);
    assert.equal(await isRefusal(fetcher), false, String(status));
  }
  // An answer without a token is not a refusal either.
  assert.equal(await isRefusal(google([200, "{}"]).fetcher), false);
  assert.equal(
    await isRefusal(async () => {
      throw new TypeError("connection refused");
    }),
    false,
  );
});

test("two things of the experience are two notices on Android, one stack on the iPhone", () => {
  const xp = (id, event) => {
    const r = buildFcmRequest(
      config,
      "ya29.x",
      { token: FID },
      {
        ...message(),
        id,
        kind: "xp",
        data: { event },
      },
    );
    return JSON.parse(r.body).message.data.thread;
  };
  // The app puts a notice in place of another with the same thread.
  assert.equal(xp("n-1", "league_up"), "xp:n-1");
  assert.equal(xp("n-2", "achievement_unlocked"), "xp:n-2");
  assert.equal(xp("n-3", "battle_place"), "battle:n-3");
  assert.equal(apnsThread("xp", { name: "xp" }), "xp");
});

test("the request: the phone, the data the app reads, the priority and the life", () => {
  const r = buildFcmRequest(config, "ya29.x", { token: FID }, message());
  assert.equal(r.url, "https://fcm.googleapis.com/v1/projects/tourricon-test/messages:send");
  assert.deepEqual(r.headers, {
    authorization: "Bearer ya29.x",
    "content-type": "application/json",
  });
  assert.deepEqual(JSON.parse(r.body), {
    message: {
      fid: FID,
      data: {
        id: "n-1",
        kind: "chat_message",
        title: "Новое сообщение по заявке",
        body: "Айжан · «Ала-Арча»",
        thread: `chat:${BOOKING}`,
        route: JSON.stringify({ name: "chat", booking_id: BOOKING, role: "tourist" }),
        path: "/account/bookings?chat=" + BOOKING,
      },
      android: { priority: "HIGH", ttl: "21600s" },
    },
  });

  const quiet = buildFcmRequest(
    config,
    "ya29.x",
    { token: FID },
    message({ kind: "xp", data: { event: "battle_place" }, urgent: false, ttl: 60.5 }),
  );
  const { data, android } = JSON.parse(quiet.body).message;
  assert.deepEqual(android, { priority: "NORMAL", ttl: "60s" });
  assert.equal(data.route, '{"name":"battle"}');
  assert.equal(data.thread, "battle:n-1");
});

test("data over 4096 bytes loses text, not the notification", () => {
  const r = buildFcmRequest(config, "t", { token: FID }, message({ body: "я".repeat(5000) }));
  const { data } = JSON.parse(r.body).message;
  const bytes = Object.entries(data).reduce((n, [k, v]) => n + Buffer.byteLength(k + v), 0);
  assert.ok(bytes <= 4096);
  assert.ok(data.body.endsWith("…"));
  assert.equal(JSON.parse(data.route).name, "chat");
});

test("Google's answers: delivered, the phone is gone, our key is refused, try again", () => {
  assert.equal(fcmVerdict(200, null), "ok");
  assert.equal(fcmVerdict(404, "UNREGISTERED"), "gone");
  assert.equal(fcmVerdict(403, "SENDER_ID_MISMATCH"), "gone");
  assert.equal(fcmVerdict(401, "UNAUTHENTICATED"), "provider");
  assert.equal(fcmVerdict(403, "PERMISSION_DENIED"), "provider");
  assert.equal(fcmVerdict(404, "NOT_FOUND"), "failed");
  assert.equal(fcmVerdict(400, "INVALID_ARGUMENT"), "failed");
  assert.equal(fcmVerdict(429, "QUOTA_EXCEEDED"), "failed");
  assert.equal(fcmVerdict(503, "UNAVAILABLE"), "failed");
  assert.equal(fcmVerdict(0, null), "failed");
});

test("sending: FCM's own code out of the details, no answer is status 0", async () => {
  const request = buildFcmRequest(config, "ya29.x", { token: FID }, message());
  const sent = google([200, { name: "projects/tourricon-test/messages/1" }]);
  assert.deepEqual(await sendFcm(request, 1000, sent.fetcher), {
    status: 200,
    reason: null,
    error: null,
  });
  assert.equal(sent.calls[0].url, request.url);
  assert.equal(sent.calls[0].init.method, "POST");
  assert.equal(sent.calls[0].init.body, request.body);

  const gone = google([
    404,
    {
      error: {
        code: 404,
        message: "Requested entity was not found.",
        status: "NOT_FOUND",
        details: [
          {
            "@type": "type.googleapis.com/google.firebase.fcm.v1.FcmError",
            errorCode: "UNREGISTERED",
          },
        ],
      },
    },
  ]);
  assert.deepEqual(await sendFcm(request, 1000, gone.fetcher), {
    status: 404,
    reason: "UNREGISTERED",
    error: "fcm 404 UNREGISTERED",
  });
  const off = google([403, { error: { code: 403, status: "PERMISSION_DENIED" } }]);
  assert.equal((await sendFcm(request, 1000, off.fetcher)).reason, "PERMISSION_DENIED");
  const page = google([502, "<html>bad gateway</html>"]);
  assert.deepEqual(await sendFcm(request, 1000, page.fetcher), {
    status: 502,
    reason: null,
    error: "fcm 502",
  });
  const down = await sendFcm(request, 1000, async () => {
    throw new Error("connection refused");
  });
  assert.deepEqual(down, { status: 0, reason: null, error: "fcm: connection refused" });
});
