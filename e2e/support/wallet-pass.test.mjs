// The Apple Wallet ticket (supabase/functions/wallet-pass, _shared/pkpass.ts,
// docs/ios-wallet.md) with a certificate made here and thrown away: the pass
// is a ZIP whose manifest names every file with its SHA-1, the signature is
// one OpenSSL accepts for that manifest and that certificate, pass.json says
// what the booking says, and the function gives a pass only to the booking's
// own traveller. Nothing is sent to Apple.
//
//   node --test e2e/support/wallet-pass.test.mjs      (Node 22; needs the openssl command)
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, test } from "node:test";
import {
  buildPkpass,
  manifestOf,
  passFiles,
  passJson,
  passSigner,
  PASS_STRINGS,
  stringsFile,
  unzip,
  zip,
} from "../../supabase/functions/_shared/pkpass.ts";
import { walletPassHandler } from "../../supabase/functions/wallet-pass/handler.ts";

const PASS_TYPE = "pass.com.tourricon.test";
const TEAM = "TESTTEAM01";
const BOOKING = "7f100000-0000-4000-8000-000000000011";
const NOW = new Date("2027-07-01T08:00:00Z");

/** What my_tour_tickets() answers for one accepted booking. */
const ticket = (over = {}) => ({
  booking_id: BOOKING,
  reference: "7F100000",
  date: "2027-07-12",
  people: 3,
  traveller: "Айжан",
  tour: { slug: "ala-kul", title: "Озеро Ала-Куль" },
  duration_hours: 10,
  meeting: {
    place: "Бишкек, площадь Ала-Тоо",
    time: "07:30",
    time_zone: "Asia/Bishkek",
    day_starts_at: "2027-07-11T18:00:00+00:00",
    starts_at: "2027-07-12T01:30:00+00:00",
    lat: 42.8746,
    lng: 74.5698,
  },
  ends_at: "2027-07-12T11:30:00+00:00",
  organizer: {
    name: "Ала-Арча Тур",
    phone: "+996555000002",
    whatsapp: "+996 555 000 002",
    telegram: "@alaarcha",
  },
  version: "20270701T080000Z",
  ...over,
});

let dir;
const pem = {};
const openssl = (...args) =>
  execFileSync("openssl", args, { cwd: dir, stdio: ["ignore", "pipe", "pipe"] });

before(() => {
  dir = mkdtempSync(join(tmpdir(), "wallet-pass-"));
  // A stand-in for Apple's intermediate, and a pass certificate it issues: the
  // subject carries the pass type (UID) and the team (OU) as Apple's does.
  openssl(
    "req",
    "-x509",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-days",
    "2",
    "-subj",
    "/CN=Test WWDR/O=Test",
    "-keyout",
    "ca.key",
    "-out",
    "ca.pem",
  );
  openssl(
    "req",
    "-new",
    "-newkey",
    "rsa:2048",
    "-nodes",
    "-keyout",
    "pass.key",
    "-out",
    "pass.csr",
    "-subj",
    `/UID=${PASS_TYPE}/CN=Pass Type ID: ${PASS_TYPE}/OU=${TEAM}/O=Test/C=US`,
  );
  openssl(
    "x509",
    "-req",
    "-in",
    "pass.csr",
    "-CA",
    "ca.pem",
    "-CAkey",
    "ca.key",
    "-CAcreateserial",
    "-days",
    "2",
    "-out",
    "pass.pem",
  );
  // The same key the old way («BEGIN RSA PRIVATE KEY»), and another key altogether.
  openssl("rsa", "-in", "pass.key", "-traditional", "-out", "pass-rsa.key");
  openssl("genrsa", "-out", "other.key", "2048");
  for (const name of ["ca.pem", "pass.pem", "pass.key", "pass-rsa.key", "other.key"]) {
    pem[name] = readFileSync(join(dir, name), "utf8");
  }
});
after(() => rmSync(dir, { recursive: true, force: true }));

const secrets = (over = {}) => {
  const values = {
    WALLET_PASS_CERT: pem["pass.pem"],
    WALLET_PASS_KEY: pem["pass.key"],
    WALLET_WWDR_CERT: pem["ca.pem"],
    SUPABASE_URL: "http://db.test",
    SUPABASE_ANON_KEY: "anon-key",
    ...over,
  };
  return (name) => values[name] ?? "";
};

const signerOf = async (over) => {
  // «now» is today for the certificate made a moment ago.
  const result = await passSigner(secrets(over), new Date());
  assert.ok("signer" in result, `no signer: ${result.problem}`);
  return result.signer;
};

/* ---------------- the pass ---------------- */

test("the signer reads the pass type and the team from the certificate", async () => {
  const signer = await signerOf();
  assert.equal(signer.passTypeId, PASS_TYPE);
  assert.equal(signer.teamId, TEAM);
  assert.ok(signer.certificate.notAfter > new Date());
});

test("a key written as «RSA PRIVATE KEY», and a secret pasted on one line, work too", async () => {
  await signerOf({ WALLET_PASS_KEY: pem["pass-rsa.key"] });
  await signerOf({
    WALLET_PASS_CERT: pem["pass.pem"].replace(/\n/g, "\\n"),
    WALLET_PASS_KEY: pem["pass.key"].replace(/\n/g, "\\n"),
  });
});

test("what is wrong with the secrets is named", async () => {
  const problem = async (over, now = new Date()) => (await passSigner(secrets(over), now)).problem;
  assert.equal(await problem({ WALLET_PASS_CERT: "" }), "not_configured");
  assert.equal(await problem({ WALLET_PASS_KEY: "" }), "not_configured");
  assert.equal(await problem({ WALLET_PASS_CERT: "not a certificate" }), "bad_certificate");
  // A certificate that is not a pass certificate: no «pass.…» in its subject.
  assert.equal(await problem({ WALLET_PASS_CERT: pem["ca.pem"] }), "bad_certificate");
  assert.equal(
    await problem({
      WALLET_PASS_KEY: "-----BEGIN PRIVATE KEY-----\nAAAA\n-----END PRIVATE KEY-----",
    }),
    "bad_key",
  );
  assert.equal(await problem({ WALLET_PASS_KEY: pem["other.key"] }), "key_mismatch");
  assert.equal(await problem({}, new Date(Date.now() + 5 * 86400_000)), "expired");
});

test("the pass: a ZIP whose manifest names every file with its SHA-1", async () => {
  const pkpass = await buildPkpass(ticket(), await signerOf(), NOW);
  const files = unzip(pkpass);
  const names = Object.keys(files).sort();
  assert.deepEqual(names, [
    "en.lproj/pass.strings",
    "icon.png",
    "icon@2x.png",
    "icon@3x.png",
    "ky.lproj/pass.strings",
    "logo.png",
    "logo@2x.png",
    "manifest.json",
    "pass.json",
    "ru.lproj/pass.strings",
    "signature",
  ]);
  const manifest = JSON.parse(new TextDecoder().decode(files["manifest.json"]));
  assert.deepEqual(
    Object.keys(manifest).sort(),
    names.filter((n) => n !== "manifest.json" && n !== "signature"),
  );
  for (const [name, sum] of Object.entries(manifest)) {
    assert.equal(sum, createHash("sha1").update(files[name]).digest("hex"), name);
  }
  // The images are PNG files.
  assert.deepEqual([...files["icon.png"].subarray(0, 4)], [0x89, 0x50, 0x4e, 0x47]);

  // The system's unzip reads the archive (CRC and sizes included).
  writeFileSync(join(dir, "ticket.pkpass"), pkpass);
  const listed = execFileSync("python3", [
    "-c",
    "import sys, zipfile; z = zipfile.ZipFile(sys.argv[1]); assert z.testzip() is None; print(len(z.namelist()))",
    join(dir, "ticket.pkpass"),
  ])
    .toString()
    .trim();
  assert.equal(listed, "11");
});

test("the signature: OpenSSL accepts it for this manifest and this certificate", async () => {
  const files = unzip(await buildPkpass(ticket(), await signerOf(), NOW));
  writeFileSync(join(dir, "manifest.json"), files["manifest.json"]);
  writeFileSync(join(dir, "signature"), files.signature);
  // The chain is checked up to the stand-in intermediate; «-purpose any»: it
  // is not a mail certificate.
  openssl(
    "cms",
    "-verify",
    "-binary",
    "-inform",
    "DER",
    "-in",
    "signature",
    "-content",
    "manifest.json",
    "-CAfile",
    "ca.pem",
    "-purpose",
    "any",
    "-out",
    "verified.json",
  );
  assert.deepEqual(readFileSync(join(dir, "verified.json")), Buffer.from(files["manifest.json"]));

  // Both certificates travel in the signature, and the signing time is signed.
  const printed = openssl(
    "cms",
    "-cmsout",
    "-print",
    "-noout",
    "-inform",
    "DER",
    "-in",
    "signature",
  ).toString();
  assert.equal(printed.match(/cert_info:/g)?.length, 2);
  assert.match(printed, /signingTime/);
  assert.match(printed, /sha256/);

  // One changed byte of the manifest and the signature no longer fits.
  const tampered = Buffer.from(files["manifest.json"]);
  tampered[10] ^= 1;
  writeFileSync(join(dir, "tampered.json"), tampered);
  assert.throws(() =>
    openssl(
      "cms",
      "-verify",
      "-binary",
      "-inform",
      "DER",
      "-in",
      "signature",
      "-content",
      "tampered.json",
      "-CAfile",
      "ca.pem",
      "-purpose",
      "any",
      "-out",
      "x.json",
    ),
  );
});

test("pass.json says what the booking says", () => {
  const pass = passJson(ticket(), { passTypeId: PASS_TYPE, teamId: TEAM });
  assert.equal(pass.formatVersion, 1);
  assert.equal(pass.passTypeIdentifier, PASS_TYPE);
  assert.equal(pass.teamIdentifier, TEAM);
  assert.equal(pass.serialNumber, BOOKING);
  assert.equal(pass.organizationName, "Tourricon");
  assert.equal(pass.description, "Озеро Ала-Куль");
  assert.equal(pass.backgroundColor, "rgb(15, 110, 116)");
  assert.equal(pass.relevantDate, "2027-07-12T01:30:00Z");
  // The tour ends the same day: kept until that day is over in Bishkek, and two more.
  assert.equal(pass.expirationDate, "2027-07-14T18:00:00Z");
  // A trek of three days is kept until two days after it ends.
  const trek = passJson(ticket({ duration_hours: 72, ends_at: "2027-07-15T01:30:00+00:00" }), {
    passTypeId: PASS_TYPE,
    teamId: TEAM,
  });
  assert.equal(trek.expirationDate, "2027-07-17T01:30:00Z");
  assert.deepEqual(pass.locations, [
    { latitude: 42.8746, longitude: 74.5698, relevantText: "text.nearby" },
  ]);
  assert.deepEqual(pass.userInfo, { version: "20270701T080000Z" });

  const t = pass.eventTicket;
  const field = (group, key) => t[group].find((f) => f.key === key);
  assert.equal(field("primaryFields", "tour").value, "Озеро Ала-Куль");
  assert.equal(field("headerFields", "date").value, "2027-07-12T12:00:00Z");
  assert.equal(field("headerFields", "date").ignoresTimeZone, true);
  assert.equal(field("secondaryFields", "time").value, "07:30");
  assert.equal(field("secondaryFields", "people").value, 3);
  assert.equal(field("auxiliaryFields", "place").value, "Бишкек, площадь Ала-Тоо");
  assert.equal(field("auxiliaryFields", "reference").value, "7F100000");
  assert.equal(field("backFields", "guide").value, "Ала-Арча Тур");
  assert.equal(field("backFields", "phone").value, "+996555000002");
  assert.equal(field("backFields", "whatsapp").value, "https://wa.me/996555000002");
  assert.equal(field("backFields", "telegram").value, "https://t.me/alaarcha");
  assert.equal(field("backFields", "traveller").value, "Айжан");
  assert.equal(
    field("backFields", "booking").value,
    `https://tourricon.com/account/bookings?id=${BOOKING}`,
  );

  // Every label and every «value.…» / «text.…» has its words in all three languages.
  const keys = new Set(["text.nearby"]);
  for (const group of [
    "headerFields",
    "primaryFields",
    "secondaryFields",
    "auxiliaryFields",
    "backFields",
  ]) {
    for (const f of t[group]) {
      keys.add(f.label);
      if (typeof f.value === "string" && /^(value|text)\./.test(f.value)) keys.add(f.value);
    }
  }
  for (const language of ["ru", "en", "ky"]) {
    for (const key of keys) assert.ok(PASS_STRINGS[language][key], `${language}: ${key}`);
    assert.deepEqual(
      Object.keys(PASS_STRINGS[language]).sort(),
      Object.keys(PASS_STRINGS.ru).sort(),
      language,
    );
  }
});

test("a booking without the hour and the coordinates: the morning of the day, no place to be near", () => {
  const bare = ticket({
    duration_hours: null,
    ends_at: null,
    meeting: {
      place: null,
      time: null,
      time_zone: "Asia/Bishkek",
      day_starts_at: "2027-07-11T18:00:00+00:00",
      starts_at: null,
      lat: null,
      lng: null,
    },
    organizer: { name: "Ала-Арча Тур", phone: null, whatsapp: null, telegram: null },
  });
  const pass = passJson(bare, { passTypeId: PASS_TYPE, teamId: TEAM });
  // 07:00 in Bishkek.
  assert.equal(pass.relevantDate, "2027-07-12T01:00:00Z");
  // The day and two more.
  assert.equal(pass.expirationDate, "2027-07-14T18:00:00Z");
  assert.equal(pass.locations, undefined);
  const t = pass.eventTicket;
  assert.equal(t.secondaryFields.find((f) => f.key === "time").value, "value.time_unknown");
  assert.equal(t.auxiliaryFields.find((f) => f.key === "place").value, "value.place_unknown");
  assert.deepEqual(
    t.backFields.map((f) => f.key),
    ["guide", "traveller", "booking", "note"],
  );
});

test("a .strings file escapes quotes; the ZIP reads back", async () => {
  assert.equal(
    stringsFile({ a: 'He said "hi"\nbye', "b\\": "c" }),
    '"a" = "He said \\"hi\\"\\nbye";\n"b\\\\" = "c";\n',
  );
  const files = {
    "a.txt": new TextEncoder().encode("привет"),
    "dir/b.bin": new Uint8Array([0, 255, 1]),
  };
  assert.deepEqual(unzip(zip(files, NOW)), files);
  const manifest = JSON.parse(
    new TextDecoder().decode(await manifestOf(passFiles({ formatVersion: 1 }))),
  );
  assert.equal(
    manifest["pass.json"],
    createHash("sha1").update('{"formatVersion":1}').digest("hex"),
  );
});

/* ---------------- the function: who gets a pass ---------------- */

const OWNER = "Bearer owner-session";
const STRANGER = "Bearer stranger-session";

/** A stand-in for PostgREST: my_tour_tickets answers by whose session asks. */
function database(calls) {
  return async (url, init) => {
    calls.push({ url: String(url), headers: init.headers, body: JSON.parse(init.body) });
    const who = init.headers.authorization;
    if (who !== OWNER && who !== STRANGER) {
      return new Response(JSON.stringify({ code: "42501", message: "permission denied" }), {
        status: 401,
      });
    }
    const asked = JSON.parse(init.body).p_booking_id;
    // The database gives the ticket to its traveller only, and only while the booking is accepted.
    return Response.json(who === OWNER && asked === BOOKING ? [ticket()] : []);
  };
}

const call = (handler, { method = "POST", path = "/wallet-pass", authorization, body } = {}) =>
  handler(
    new Request(`http://fn.test/functions/v1${path}`, {
      method,
      headers: { ...(authorization ? { authorization } : {}), "content-type": "application/json" },
      body:
        method === "POST" ? JSON.stringify(body ?? { booking_id: BOOKING, lang: "en" }) : undefined,
    }),
  );

test("the booking's traveller gets a signed pass; the question goes to the database with their own session", async () => {
  const calls = [];
  const handler = walletPassHandler({ env: secrets(), fetch: database(calls) });
  const res = await call(handler, { authorization: OWNER });
  assert.equal(res.status, 200);
  assert.equal(res.headers.get("content-type"), "application/vnd.apple.pkpass");
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.match(res.headers.get("content-disposition"), /tourricon-7F100000\.pkpass/);
  const files = unzip(new Uint8Array(await res.arrayBuffer()));
  const pass = JSON.parse(new TextDecoder().decode(files["pass.json"]));
  assert.equal(pass.serialNumber, BOOKING);
  assert.equal(pass.passTypeIdentifier, PASS_TYPE);
  assert.ok(files.signature.length > 1000);

  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "http://db.test/rest/v1/rpc/my_tour_tickets");
  assert.equal(calls[0].headers.authorization, OWNER);
  assert.equal(calls[0].headers.apikey, "anon-key");
  assert.deepEqual(calls[0].body, { p_lang: "en", p_booking_id: BOOKING });
});

test("anyone else is refused", async () => {
  const calls = [];
  const handler = walletPassHandler({ env: secrets(), fetch: database(calls) });

  // Another account: the same answer as for a booking that does not exist.
  const stranger = await call(handler, { authorization: STRANGER });
  assert.equal(stranger.status, 404);
  assert.deepEqual(await stranger.json(), { error: "not_found" });
  const missing = await call(handler, {
    authorization: OWNER,
    body: { booking_id: "7f100000-0000-4000-8000-000000000099" },
  });
  assert.equal(missing.status, 404);

  // No session: the database is not even asked.
  const before = calls.length;
  const guest = await call(handler);
  assert.equal(guest.status, 401);
  assert.equal(calls.length, before);

  // A session the database does not know.
  const forged = await call(handler, { authorization: "Bearer made-up" });
  assert.equal(forged.status, 401);

  // Not a booking id; not a POST.
  assert.equal(
    (await call(handler, { authorization: OWNER, body: { booking_id: "1 or 1=1" } })).status,
    400,
  );
  assert.equal((await call(handler, { method: "GET", authorization: OWNER })).status, 405);
  for (const res of [stranger, guest, forged])
    assert.notEqual(res.headers.get("content-type"), "application/vnd.apple.pkpass");
});

test("without the secrets: «not configured», and the status says so", async () => {
  const calls = [];
  const handler = walletPassHandler({
    env: secrets({ WALLET_PASS_CERT: "", WALLET_PASS_KEY: "" }),
    fetch: database(calls),
  });
  const status = await call(handler, { method: "GET", path: "/wallet-pass/status" });
  assert.deepEqual(await status.json(), { configured: false, reason: "not_configured" });
  const res = await call(handler, { authorization: OWNER });
  assert.equal(res.status, 503);
  assert.deepEqual(await res.json(), { error: "not_configured", reason: "not_configured" });
  assert.equal(calls.length, 0);

  // A key that is not the certificate's: no pass either, and the reason is told.
  const wrong = walletPassHandler({
    env: secrets({ WALLET_PASS_KEY: pem["other.key"] }),
    fetch: database(calls),
  });
  assert.deepEqual(
    await (await call(wrong, { method: "GET", path: "/wallet-pass/status" })).json(),
    { configured: false, reason: "key_mismatch" },
  );
  assert.equal((await call(wrong, { authorization: OWNER })).status, 503);
});

test("with the secrets the status tells when the certificate runs out, and nothing else", async () => {
  const handler = walletPassHandler({ env: secrets(), fetch: database([]) });
  const status = await (await call(handler, { method: "GET", path: "/wallet-pass/status" })).json();
  assert.deepEqual(Object.keys(status).sort(), ["configured", "expires_at"]);
  assert.equal(status.configured, true);
  assert.ok(new Date(status.expires_at) > new Date());

  // The certificate ran out while the function was running.
  const later = walletPassHandler({
    env: secrets(),
    fetch: database([]),
    now: () => new Date(Date.now() + 5 * 86400_000),
  });
  assert.deepEqual(
    await (await call(later, { method: "GET", path: "/wallet-pass/status" })).json(),
    { configured: false, reason: "expired" },
  );
});
