// A stand-in for a browser push service (FCM, Mozilla, Apple), for the e2e
// tests of browser notifications only (docs/push.md). HTTPS, like the real
// ones: push-notify refuses any other address. run.sh makes a certificate for
// 127.0.0.1 each run and gives it to the processes that call this server
// (NODE_EXTRA_CA_CERTS).
//
//   POST /__mock/subscriptions        a new «browser»: its own P-256 key pair and
//                                     auth secret; answers {id, endpoint, p256dh, auth}
//                                     (what PushSubscription.toJSON() gives a page)
//   POST /__mock/subscriptions/<id>   {status}: how /push/<id> answers from now on
//                                     (201 by default; 410 — the browser unsubscribed)
//   GET  /__mock/received?id=<id>     what came to that browser: the headers, the VAPID
//                                     token checked against its key, the payload decrypted
//   POST /__mock/reset
//   POST /push/<id>                   the push endpoint: RFC 8030 + RFC 8291 + RFC 8292
//
// No dependencies: plain Node.
import { createServer } from "node:https";
import { readFileSync } from "node:fs";
import {
  createDecipheriv,
  createECDH,
  createHmac,
  createPublicKey,
  randomBytes,
  randomUUID,
  verify,
} from "node:crypto";

const PORT = Number(process.env.E2E_PUSH_PORT ?? 24336);
const BASE = `https://127.0.0.1:${PORT}`;

/** id → {ecdh, auth, status, received[]} */
const browsers = new Map();

const b64u = (buf) => Buffer.from(buf).toString("base64url");
const hmac = (key, data) => createHmac("sha256", key).update(data).digest();

/** RFC 8291: the payload of an aes128gcm body for this browser. */
function decrypt(browser, body) {
  const salt = body.subarray(0, 16);
  const rs = body.readUInt32BE(16);
  const idlen = body[20];
  const serverPublic = body.subarray(21, 21 + idlen);
  const ciphertext = body.subarray(21 + idlen);
  const clientPublic = browser.ecdh.getPublicKey();
  const ecdhSecret = browser.ecdh.computeSecret(serverPublic);
  const prkKey = hmac(browser.auth, ecdhSecret);
  const keyInfo = Buffer.concat([
    Buffer.from("WebPush: info\0"),
    clientPublic,
    serverPublic,
    Buffer.from([1]),
  ]);
  const ikm = hmac(prkKey, keyInfo);
  const prk = hmac(salt, ikm);
  const cek = hmac(
    prk,
    Buffer.concat([Buffer.from("Content-Encoding: aes128gcm\0"), Buffer.from([1])]),
  ).subarray(0, 16);
  const nonce = hmac(
    prk,
    Buffer.concat([Buffer.from("Content-Encoding: nonce\0"), Buffer.from([1])]),
  ).subarray(0, 12);
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(ciphertext.length - 16));
  const padded = Buffer.concat([
    decipher.update(ciphertext.subarray(0, ciphertext.length - 16)),
    decipher.final(),
  ]);
  // The last record: the data, the delimiter 0x02, then zeroes.
  let end = padded.length - 1;
  while (end >= 0 && padded[end] === 0) end--;
  if (padded[end] !== 2) throw new Error("no last-record delimiter");
  return { rs, length: body.length, text: padded.subarray(0, end).toString("utf8") };
}

/** RFC 8292: «vapid t=<jwt>, k=<key>» — the token's claims and whether the key signed it. */
function checkVapid(header) {
  const m = /^vapid\s+t=([^,\s]+),\s*k=([A-Za-z0-9_-]+)/i.exec(header ?? "");
  if (!m) return { valid: false, error: `bad authorization: ${header}` };
  const [token, key] = [m[1], m[2]];
  const [head, claims, signature] = token.split(".");
  const raw = Buffer.from(key, "base64url");
  const publicKey = createPublicKey({
    key: { kty: "EC", crv: "P-256", x: b64u(raw.subarray(1, 33)), y: b64u(raw.subarray(33, 65)) },
    format: "jwk",
  });
  const valid = verify(
    "sha256",
    Buffer.from(`${head}.${claims}`),
    { key: publicKey, dsaEncoding: "ieee-p1363" },
    Buffer.from(signature, "base64url"),
  );
  return {
    valid,
    key,
    header: JSON.parse(Buffer.from(head, "base64url").toString()),
    claims: JSON.parse(Buffer.from(claims, "base64url").toString()),
  };
}

const send = (res, status, body) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(body === undefined ? "" : JSON.stringify(body));
};
const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });

createServer(
  { cert: readFileSync(process.env.E2E_PUSH_CERT), key: readFileSync(process.env.E2E_PUSH_KEY) },
  async (req, res) => {
    const url = new URL(req.url, BASE);
    const body = await readBody(req);
    try {
      if (req.method === "POST" && url.pathname === "/__mock/reset") {
        browsers.clear();
        return send(res, 204);
      }
      if (req.method === "POST" && url.pathname === "/__mock/subscriptions") {
        const id = randomUUID();
        const ecdh = createECDH("prime256v1");
        ecdh.generateKeys();
        const browser = { ecdh, auth: randomBytes(16), status: 201, received: [] };
        browsers.set(id, browser);
        return send(res, 200, {
          id,
          endpoint: `${BASE}/push/${id}`,
          p256dh: b64u(ecdh.getPublicKey()),
          auth: b64u(browser.auth),
        });
      }
      const set = /^\/__mock\/subscriptions\/([\w-]+)$/.exec(url.pathname);
      if (req.method === "POST" && set) {
        const browser = browsers.get(set[1]);
        if (!browser) return send(res, 404, { error: "no such browser" });
        browser.status = Number(JSON.parse(body.toString() || "{}").status ?? 201);
        return send(res, 204);
      }
      if (req.method === "GET" && url.pathname === "/__mock/received") {
        return send(res, 200, browsers.get(url.searchParams.get("id") ?? "")?.received ?? []);
      }
      const push = /^\/push\/([\w-]+)$/.exec(url.pathname);
      if (req.method === "POST" && push) {
        const browser = browsers.get(push[1]);
        // A push service forgets an endpoint it does not know.
        if (!browser) return send(res, 404, { error: "unknown endpoint" });
        const entry = {
          status: browser.status,
          encoding: req.headers["content-encoding"] ?? null,
          ttl: req.headers["ttl"] ?? null,
          urgency: req.headers["urgency"] ?? null,
          vapid: checkVapid(req.headers["authorization"]),
          payload: null,
          error: null,
        };
        try {
          const { text, length } = decrypt(browser, body);
          entry.length = length;
          entry.payload = JSON.parse(text);
        } catch (e) {
          entry.error = String(e?.message ?? e);
        }
        browser.received.push(entry);
        return send(res, browser.status, browser.status >= 400 ? { error: "scripted" } : undefined);
      }
      return send(res, 404, { error: "not found" });
    } catch (e) {
      return send(res, 500, { error: String(e?.message ?? e) });
    }
  },
).listen(PORT, "127.0.0.1", () => console.log(`push service mock on ${BASE}`));
