// A stand-in for TransitPay eSIM API v1 and for Resend, for the e2e tests only
// (docs/extra.md, «eSIM Travel»). TransitPay has no test environment; this
// server answers with the examples of its documentation (llms-full.txt):
//   /api/v1/esim/packages[/{id}]   the catalogue (two Georgia packages, one Europe)
//   /api/v1/esim/orders            POST: 202 a new order, 200 the same clientRequestId,
//                                  400 idempotency_conflict / insufficient_balance /
//                                  package_unavailable; GET ?clientRequestId=
//   /api/v1/esim/orders/{id}       each read moves the order one step along its
//                                  script (Accepted → Processing → Issued by default)
//   /api/v1/account[/operations]   balance; Reserve, Capture, Release
//   /resend/emails                 Resend: keeps the email
//   /telegram-oauth/*              Telegram Login (OIDC): /auth sends the browser back
//                                  with a code, /token signs an ID token (RS256) for
//                                  the user set through /__mock/telegram-user, JWKS
//   /telegram-api/bot<token>/*     the Bot API: keeps every call, answers like Telegram
//   /whatsapp-api/<v>/<id>/messages  the WhatsApp Cloud API: keeps every message (the
//                                  code is in it); +996555403403 is refused (undeliverable)
//   /__mock/reset, /__mock/scenario, /__mock/state, /__mock/telegram-user   control for the tests
// Every TransitPay request must carry X-Api-Key = E2E_TRANSITPAY_KEY (run.sh
// makes a random one each run).
// No dependencies: plain Node.
import { createServer } from "node:http";
import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";

// Telegram's signing key for the tests: made once per run; the JWKS publishes it.
const TG_KEYS = generateKeyPairSync("rsa", { modulusLength: 2048 });
const TG_JWK = {
  ...TG_KEYS.publicKey.export({ format: "jwk" }),
  kid: "e2e-1",
  alg: "RS256",
  use: "sig",
};
const b64u = (buf) => Buffer.from(buf).toString("base64url");
function signIdToken(claims) {
  const head = b64u(JSON.stringify({ alg: "RS256", kid: "e2e-1", typ: "JWT" }));
  const body = b64u(JSON.stringify(claims));
  const signature = createSign("RSA-SHA256")
    .update(`${head}.${body}`)
    .end()
    .sign(TG_KEYS.privateKey);
  return `${head}.${body}.${b64u(signature)}`;
}

const PORT = Number(process.env.E2E_TRANSITPAY_PORT ?? 54335);
const API_KEY = process.env.E2E_TRANSITPAY_KEY;
if (!API_KEY) {
  console.error("E2E_TRANSITPAY_KEY is required (e2e/run.sh sets it)");
  process.exit(1);
}

const PACKAGES = () => [
  {
    id: "3f2c8a61-5d4e-4b7a-9c1e-2a6b8d0f4e17",
    code: "GE_1GB_7D",
    name: "Georgia · 1 GB · 7 days",
    destinationCode: "GE",
    coveredCountryCodes: ["GE"],
    dataAllowanceType: "Total",
    dataVolumeBytes: 1073741824,
    validityDays: 7,
    fupPolicy: null,
    priceAmount: "1.9500",
    currency: "USD",
    isAvailable: true,
    activationType: "OnFirstConnection",
    isRefundable: true,
    ipLocation: "GE",
    networks: [
      {
        countryCode: "GE",
        operators: [
          { name: "Example Mobile", networkType: "5G" },
          { name: "Example Telecom", networkType: "4G" },
        ],
      },
    ],
    networkTypes: "4G/5G",
    unusedValidityDays: 180,
    receivesSms: false,
  },
  {
    id: "a7d94e02-6b1c-4f38-8e5a-0c2b9d7f1e63",
    code: "GE_1GB_DAILY_30D_512K",
    name: "Georgia · 1 GB/day · 30 days",
    destinationCode: "GE",
    coveredCountryCodes: ["GE"],
    dataAllowanceType: "PerDay",
    dataVolumeBytes: 1073741824,
    validityDays: 30,
    fupPolicy: "512Kbps",
    priceAmount: "14.3000",
    currency: "USD",
    isAvailable: true,
    activationType: "OnInstallation",
    isRefundable: false,
    ipLocation: null,
    networks: null,
    networkTypes: null,
    unusedValidityDays: null,
    receivesSms: null,
  },
  {
    id: "e5d2b8a0-3c1f-4e6a-9b7d-2f8c4a6e1d30",
    code: "EU_5GB_30D",
    name: "Europe · 5 GB · 30 days",
    destinationCode: "EUROPE",
    coveredCountryCodes: ["FR", "DE", "IT", "ES", "GE"],
    dataAllowanceType: "Total",
    dataVolumeBytes: 5368709120,
    validityDays: 30,
    fupPolicy: null,
    priceAmount: "9.0000",
    currency: "USD",
    isAvailable: true,
    activationType: "OnInstallation",
    isRefundable: true,
    ipLocation: "FR/NL/UK",
    networks: null,
    networkTypes: "4G/5G",
    unusedValidityDays: 180,
    receivesSms: true,
  },
];

let state;
function reset() {
  state = {
    packages: new Map(PACKAGES().map((p) => [p.id, p])),
    orders: new Map(),
    byClient: new Map(),
    balance: 248.05,
    reserved: 0,
    operations: [],
    // What the next order requests get: "accept" (default), "timeout" (the
    // order is made, the answer comes too late), "error500",
    // "insufficient_balance", "package_unavailable".
    nextOrders: [],
    // Status scripts for the next new orders.
    scripts: [],
    // 401 to everything (a revoked key).
    unauthorized: false,
    requests: [],
    emails: [],
    // Telegram: who signs in next (claims of the ID token), the codes given out,
    // every Bot API call, and the next message id.
    telegramUser: null,
    telegramCodes: new Map(),
    telegramCalls: [],
    telegramMessageId: 100,
    // WhatsApp Cloud API: every message sent.
    whatsapp: [],
    count: 0,
  };
}
reset();

const money = (n) => n.toFixed(4);
const now = () => new Date().toISOString();

function send(res, status, body, headers = {}) {
  res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
  res.end(body === undefined ? "" : JSON.stringify(body));
}
const problem = (res, status, title, detail, errors) =>
  send(
    res,
    status,
    { title, status, detail, ...(errors ? { errors } : {}) },
    {
      "content-type": "application/problem+json",
    },
  );
const validation = (res, code, property) =>
  problem(
    res,
    400,
    "Validation exception",
    `Validation failed: \n -- ${property}: ${code} Severity: Error`,
    [{ propertyName: property, errorMessage: code, errorCode: code }],
  );

const short = (o) => ({
  id: o.id,
  clientRequestId: o.clientRequestId,
  packageName: o.packageName,
  priceAmount: o.priceAmount,
  currency: "USD",
  status: o.status,
  refundStatus: "None",
  createdAtUtc: o.createdAtUtc,
});

function full(o) {
  const p = state.packages.get(o.packageId);
  const issued = o.status === "Issued";
  return {
    ...short(o),
    package: {
      id: p.id,
      name: p.name,
      destinationCode: p.destinationCode,
      coveredCountryCodes: p.coveredCountryCodes,
      dataAllowanceType: p.dataAllowanceType,
      dataVolumeBytes: p.dataVolumeBytes,
      validityDays: p.validityDays,
      fupPolicy: p.fupPolicy,
      activationType: p.activationType,
      isRefundable: p.isRefundable,
    },
    issuedAtUtc: o.issuedAtUtc ?? null,
    failedAtUtc: o.failedAtUtc ?? null,
    refundRequestedAtUtc: null,
    refundResolvedAtUtc: null,
    refundReasonCode: null,
    esim: issued
      ? {
          iccid: `8900000000000000${String(o.n).padStart(4, "0")}`,
          expiresAtUtc: "2027-04-24T09:15:41Z",
        }
      : { iccid: null, expiresAtUtc: null },
    installation: issued
      ? {
          activationCode: `LPA:1$smdp.example.com$E2E-MATCHING-ID-${String(o.n).padStart(4, "0")}`,
          smdpAddress: "smdp.example.com",
          matchingId: `E2E-MATCHING-ID-${String(o.n).padStart(4, "0")}`,
          apn: "internet",
        }
      : null,
  };
}

const op = (kind, amount, orderId) =>
  state.operations.unshift({
    id: randomUUID(),
    kind,
    amount: money(amount),
    currency: "USD",
    orderId: orderId ?? null,
    createdAtUtc: now(),
  });

function createOrder(packageId, clientRequestId) {
  const p = state.packages.get(packageId);
  const price = Number(p.priceAmount);
  const o = {
    id: randomUUID(),
    n: ++state.count,
    clientRequestId,
    packageId,
    packageName: p.name,
    priceAmount: p.priceAmount,
    status: "Accepted",
    createdAtUtc: now(),
    script: state.scripts.shift() ?? ["Accepted", "Processing", "Issued"],
    step: 0,
  };
  state.orders.set(o.id, o);
  state.byClient.set(clientRequestId, o.id);
  state.reserved += price;
  op("Reserve", price, o.id);
  return o;
}

/** One read moves the order one step; Issued and Failed are final. */
function advance(o) {
  if (o.status === "Issued" || o.status === "Failed") return;
  o.step = Math.min(o.step + 1, o.script.length - 1);
  o.status = o.script[o.step];
  const price = Number(o.priceAmount);
  if (o.status === "Issued") {
    o.issuedAtUtc = now();
    state.reserved -= price;
    state.balance -= price;
    op("Capture", price, o.id);
  } else if (o.status === "Failed") {
    o.failedAtUtc = now();
    state.reserved -= price;
    op("Release", price, o.id);
  }
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function api(req, res, path, url, raw) {
  const keyOk = req.headers["x-api-key"] === API_KEY;
  state.requests.push({
    method: req.method,
    path: path.replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, "{id}"),
    keyOk,
    at: Date.now(),
  });
  if (!keyOk || state.unauthorized) {
    return problem(res, 401, "Unauthorized", "A valid API key is required.");
  }

  if (req.method === "GET" && path === "/esim/packages") {
    const code = url.searchParams.get("destinationCode");
    const items = [...state.packages.values()].filter(
      (p) => !code || p.destinationCode.toLowerCase() === code.toLowerCase(),
    );
    return send(res, 200, { items });
  }
  let m = /^\/esim\/packages\/([^/]+)$/.exec(path);
  if (req.method === "GET" && m) {
    const p = state.packages.get(m[1].toLowerCase());
    return p ? send(res, 200, p) : problem(res, 404, "Not found", "eSIM package not found.");
  }

  if (req.method === "POST" && path === "/esim/orders") {
    let body;
    try {
      body = JSON.parse(raw.toString() || "null");
    } catch {
      body = null;
    }
    if (!body || !UUID.test(body.packageId ?? "") || typeof body.clientRequestId !== "string") {
      return send(res, 400, {
        title: "One or more validation errors occurred.",
        status: 400,
        errors: { $: ["The request is not valid."] },
      });
    }
    const existing = state.byClient.get(body.clientRequestId);
    if (existing) {
      const o = state.orders.get(existing);
      if (o.packageId !== body.packageId.toLowerCase())
        return validation(res, "idempotency_conflict", "PackageId");
      return send(res, 200, short(o));
    }
    const behaviour = state.nextOrders.shift() ?? "accept";
    if (behaviour === "error500")
      return problem(res, 500, "Internal Server Error", "Unexpected error.");
    if (behaviour === "insufficient_balance")
      return validation(res, "insufficient_balance", "PriceAmount");
    const p = state.packages.get(body.packageId.toLowerCase());
    if (!p) return problem(res, 404, "Not found", "eSIM package not found.");
    if (behaviour === "package_unavailable" || !p.isAvailable) {
      return validation(res, "package_unavailable", "PackageId");
    }
    if (state.balance - state.reserved < Number(p.priceAmount)) {
      return validation(res, "insufficient_balance", "PriceAmount");
    }
    const o = createOrder(p.id, body.clientRequestId);
    if (behaviour === "timeout") {
      // The order is saved, the answer comes after the client gave up.
      await new Promise((r) => setTimeout(r, 4000));
    }
    return send(res, 202, short(o), { location: `/api/v1/esim/orders/${o.id}` });
  }

  if (req.method === "GET" && path === "/esim/orders") {
    const cid = url.searchParams.get("clientRequestId");
    const all = [...state.orders.values()].reverse();
    const items = (cid ? all.filter((o) => o.clientRequestId === cid) : all).map(short);
    return send(res, 200, { items, page: 1, pageSize: 20, hasNext: false });
  }
  m = /^\/esim\/orders\/([^/]+)$/.exec(path);
  if (req.method === "GET" && m) {
    const o = state.orders.get(m[1].toLowerCase());
    if (!o) return problem(res, 404, "Not found", "eSIM order not found.");
    advance(o);
    return send(res, 200, full(o));
  }

  if (req.method === "GET" && path === "/account") {
    return send(res, 200, {
      currency: "USD",
      balance: money(state.balance),
      reservedAmount: money(state.reserved),
      availableAmount: money(state.balance - state.reserved),
    });
  }
  if (req.method === "GET" && path === "/account/operations") {
    return send(res, 200, {
      items: state.operations.slice(0, 20),
      page: 1,
      pageSize: 20,
      hasNext: false,
    });
  }
  return problem(res, 404, "Not found", "Not found.");
}

const readBody = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => resolve(Buffer.concat(chunks)));
  });

/* ---------------- Telegram Login (OIDC) ---------------- */
function telegramOauth(req, res, url, raw) {
  const path = url.pathname.slice("/telegram-oauth".length);
  if (path === "/.well-known/jwks.json") return send(res, 200, { keys: [TG_JWK] });
  if (path === "/photo.jpg") {
    // A tiny JPEG-like blob: telegram-auth copies it to the avatars bucket.
    res.writeHead(200, { "content-type": "image/jpeg" });
    return res.end(Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
  }
  if (path === "/auth") {
    // The consent screen: straight back with a code, or an error when no user is set.
    const redirect = new URL(url.searchParams.get("redirect_uri"));
    redirect.searchParams.set("state", url.searchParams.get("state") ?? "");
    if (!state.telegramUser) {
      redirect.searchParams.set("error", "access_denied");
    } else {
      const code = randomUUID();
      state.telegramCodes.set(code, {
        user: state.telegramUser,
        nonce: url.searchParams.get("nonce"),
        clientId: url.searchParams.get("client_id"),
        challenge: url.searchParams.get("code_challenge"),
      });
      redirect.searchParams.set("code", code);
    }
    res.writeHead(302, { location: redirect.toString() });
    return res.end();
  }
  if (path === "/token" && req.method === "POST") {
    const params = new URLSearchParams(raw.toString());
    const grant = state.telegramCodes.get(params.get("code") ?? "");
    const auth = req.headers.authorization ?? "";
    if (!grant || !auth.startsWith("Basic ")) return send(res, 400, { error: "invalid_grant" });
    state.telegramCodes.delete(params.get("code"));
    const now = Math.floor(Date.now() / 1000);
    const u = grant.user;
    const id_token = signIdToken({
      iss: "https://oauth.telegram.org",
      aud: grant.clientId,
      sub: String(u.id),
      iat: now,
      exp: now + 3600,
      nonce: grant.nonce,
      id: u.id,
      name: [u.given_name, u.family_name].filter(Boolean).join(" "),
      given_name: u.given_name,
      family_name: u.family_name,
      preferred_username: u.username,
      ...(u.picture ? { picture: u.picture } : {}),
      ...(u.phone_number ? { phone_number: u.phone_number, phone_number_verified: true } : {}),
    });
    return send(res, 200, {
      access_token: "e2e",
      token_type: "Bearer",
      expires_in: 3600,
      id_token,
    });
  }
  return send(res, 404, { message: "not found" });
}

/* ---------------- the WhatsApp Cloud API ---------------- */
function whatsappApi(req, res, url, raw) {
  const m = /^\/whatsapp-api\/(v[\d.]+)\/([^/]+)\/messages$/.exec(url.pathname);
  if (!m || req.method !== "POST")
    return send(res, 404, { error: { message: "Unknown path", code: 100 } });
  if (req.headers.authorization !== `Bearer ${process.env.E2E_WHATSAPP_TOKEN ?? "e2e-wa-token"}`)
    return send(res, 401, { error: { message: "Invalid OAuth access token", code: 190 } });
  const body = raw.length ? JSON.parse(raw.toString()) : {};
  const bodyParam = body.template?.components?.find((c) => c.type === "body")?.parameters?.[0];
  state.whatsapp.push({
    phoneNumberId: m[2],
    to: body.to,
    // A status update («read», the sign-in by a message) or a message type.
    status: body.status ?? null,
    messageId: body.message_id ?? null,
    type: body.type ?? null,
    template: body.template?.name,
    language: body.template?.language?.code,
    code: bodyParam?.text ?? null,
    button:
      body.template?.components?.find((c) => c.type === "button")?.parameters?.[0]?.text ?? null,
  });
  if (body.to === "996555403403")
    return send(res, 400, { error: { message: "(#131026) Message undeliverable", code: 131026 } });
  return send(res, 200, {
    messaging_product: "whatsapp",
    contacts: [{ input: body.to, wa_id: body.to }],
    messages: [{ id: `wamid.e2e${state.whatsapp.length}` }],
  });
}

/* ---------------- the Bot API ---------------- */
function telegramApi(req, res, url, raw) {
  const m = /^\/telegram-api\/bot([^/]+)\/(\w+)$/.exec(url.pathname);
  if (!m) return send(res, 404, { ok: false, error_code: 404, description: "Not Found" });
  const [, token, method] = m;
  if (token !== (process.env.E2E_TELEGRAM_BOT_TOKEN ?? "e2e-bot-token"))
    return send(res, 401, { ok: false, error_code: 401, description: "Unauthorized" });
  const body = raw.length ? JSON.parse(raw.toString()) : {};
  state.telegramCalls.push({ method, ...body });
  if (method === "getMe")
    return send(res, 200, {
      ok: true,
      result: { id: 1, is_bot: true, username: "TourriconE2EBot" },
    });
  if (method === "sendMessage") {
    if (body.chat_id === 403403)
      return send(res, 403, {
        ok: false,
        error_code: 403,
        description: "Forbidden: bot was blocked by the user",
      });
    return send(res, 200, {
      ok: true,
      result: {
        message_id: ++state.telegramMessageId,
        chat: { id: body.chat_id },
        text: body.text,
      },
    });
  }
  return send(res, 200, { ok: true, result: true });
}

createServer(async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host}`);
    const raw = await readBody(req);
    if (url.pathname.startsWith("/api/v1/"))
      return await api(req, res, url.pathname.slice(7), url, raw);

    if (url.pathname === "/resend/emails" && req.method === "POST") {
      const body = JSON.parse(raw.toString());
      state.emails.push({
        to: body.to?.[0],
        subject: body.subject,
        html: body.html,
        text: body.text,
        idempotencyKey: req.headers["idempotency-key"] ?? null,
      });
      return send(res, 200, { id: `re_${state.emails.length}` });
    }

    // NBKR's rates of the day for «≈ 13 100 ₸» beside som (src/routes/api.rates.ts, src/lib/currency.ts).
    if (url.pathname === "/nbkr/daily.xml") {
      res.writeHead(200, { "content-type": "application/xml; charset=utf-8" });
      return res.end(
        '<?xml version="1.0" encoding="windows-1251"?><CurrencyRates Name="Daily Exchange Rates" Date="18.11.2026">' +
          '<Currency ISOCode="USD"><Nominal>1</Nominal><Value>87,4500</Value></Currency>' +
          '<Currency ISOCode="EUR"><Nominal>1</Nominal><Value>101,2000</Value></Currency>' +
          '<Currency ISOCode="CNY"><Nominal>1</Nominal><Value>13,1030</Value></Currency>' +
          '<Currency ISOCode="KZT"><Nominal>1</Nominal><Value>0,1907</Value></Currency>' +
          '<Currency ISOCode="RUB"><Nominal>1</Nominal><Value>1,0639</Value></Currency></CurrencyRates>',
      );
    }
    // MET Norway's Locationforecast (src/lib/weatherServer.ts, docs/weather.md):
    // the next 24 hours from the current hour (the ram's «Погода сейчас»: now
    // +7°, partly cloudy, +2…+14° over the day), then the days from the day
    // after tomorrow in Bishkek on, six-hourly, so the tour page has a day to
    // show: day d from today — min +d°, max +(11 + d)°, rain around noon.
    if (url.pathname === "/met/locationforecast") {
      const now = Math.floor(Date.now() / 3600_000) * 3600_000;
      const at = (ms) => new Date(ms).toISOString();
      const temps = [7, 9, 12, 14, 11, 4, 2];
      const hourly = temps.map((t, i) => ({
        time: at(now + i * 4 * 3600_000),
        data: {
          instant: { details: { air_temperature: t + 0.3 } },
          ...(i === 0 ? { next_1_hours: { summary: { symbol_code: "partlycloudy_day" } } } : {}),
        },
      }));
      const local = new Date(now + 6 * 3600_000);
      const midnight = (d) =>
        Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() + d) -
        6 * 3600_000;
      const six = (symbol, details) => ({
        summary: { symbol_code: symbol },
        ...(details ? { details } : {}),
      });
      const daily = [];
      for (let d = 2; d <= 9; d++) {
        const m = midnight(d);
        daily.push(
          {
            time: at(m),
            data: {
              instant: { details: { air_temperature: d + 1.2 } },
              next_6_hours: six("cloudy"),
            },
          },
          {
            time: at(m + 6 * 3600_000),
            data: {
              instant: { details: { air_temperature: d + 0.2 } },
              next_6_hours: six("lightrain"),
            },
          },
          {
            time: at(m + 12 * 3600_000),
            data: {
              instant: { details: { air_temperature: 9.2 + d } },
              next_6_hours: six("lightrain", {
                air_temperature_min: 8 + d,
                air_temperature_max: 11 + d,
              }),
            },
          },
          {
            time: at(m + 18 * 3600_000),
            data: {
              instant: { details: { air_temperature: d + 5.2 } },
              next_6_hours: six("cloudy"),
            },
          },
        );
      }
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ properties: { timeseries: [...hourly, ...daily] } }));
    }
    if (url.pathname.startsWith("/telegram-oauth/")) return telegramOauth(req, res, url, raw);
    if (url.pathname.startsWith("/telegram-api/")) return telegramApi(req, res, url, raw);
    if (url.pathname.startsWith("/whatsapp-api/")) return whatsappApi(req, res, url, raw);
    if (url.pathname === "/__mock/telegram-user" && req.method === "POST") {
      state.telegramUser = raw.length ? JSON.parse(raw.toString()) : null;
      return send(res, 200, { ok: true });
    }

    if (url.pathname === "/__mock/reset" && req.method === "POST") {
      reset();
      return send(res, 200, { ok: true });
    }
    if (url.pathname === "/__mock/scenario" && req.method === "POST") {
      const s = JSON.parse(raw.toString() || "{}");
      if (Array.isArray(s.nextOrders)) state.nextOrders.push(...s.nextOrders);
      if (Array.isArray(s.scripts)) state.scripts.push(...s.scripts);
      if (typeof s.unauthorized === "boolean") state.unauthorized = s.unauthorized;
      if (typeof s.balance === "number") state.balance = s.balance;
      for (const [id, patch] of Object.entries(s.packages ?? {})) {
        const p = state.packages.get(id);
        if (p) Object.assign(p, patch);
      }
      return send(res, 200, { ok: true });
    }
    if (url.pathname === "/__mock/state") {
      return send(res, 200, {
        orders: [...state.orders.values()].map((o) => ({ ...short(o), packageId: o.packageId })),
        balance: money(state.balance),
        reserved: money(state.reserved),
        operations: state.operations,
        requests: state.requests,
        emails: state.emails,
        telegram: state.telegramCalls,
        whatsapp: state.whatsapp,
      });
    }
    return send(res, 404, { message: "not found" });
  } catch (err) {
    console.error(err);
    return send(res, 500, { message: String(err?.message ?? err) });
  }
}).listen(PORT, "127.0.0.1", () => console.log(`transitpay mock on http://127.0.0.1:${PORT}`));
