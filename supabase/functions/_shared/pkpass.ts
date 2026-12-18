// An Apple Wallet pass (.pkpass) for a confirmed booking (docs/ios-wallet.md):
// what the pass says, and the three things that make a folder of files a pass —
// manifest.json (the SHA-1 of every file), «signature» (a detached PKCS #7
// signature of the manifest, made with the Pass Type ID certificate) and the
// ZIP around them. Web Crypto only — the same in Deno (Supabase) and in Node
// (the tests, e2e/support/wallet-pass.test.mjs). Nothing here reads the
// environment or the database, and nothing is sent to Apple: Wallet checks the
// signature on the phone.

import { APPLE_WWDR_G4_PEM } from "./apple-wwdr.ts";
import { PASS_IMAGES } from "./pass-images.ts";

type Bytes = Uint8Array<ArrayBuffer>;

/* ---------------- bytes ---------------- */

const text = (s: string): Bytes => new TextEncoder().encode(s) as Bytes;

function concat(...parts: Uint8Array[]): Bytes {
  const out = new Uint8Array(new ArrayBuffer(parts.reduce((n, p) => n + p.length, 0)));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

function fromBase64(base64: string): Bytes {
  const raw = atob(base64);
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

const hex = (bytes: Uint8Array) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");

/** The blocks of a PEM text by their label; a secret pasted on one line keeps «\n» as two characters. */
export function pemBlocks(pem: string): { label: string; der: Bytes }[] {
  const out: { label: string; der: Bytes }[] = [];
  const re = /-----BEGIN ([A-Z0-9 ]+)-----([\s\S]*?)-----END \1-----/g;
  for (const m of pem.replace(/\\n/g, "\n").matchAll(re)) {
    out.push({ label: m[1], der: fromBase64(m[2].replace(/\s+/g, "")) });
  }
  return out;
}

/* ---------------- DER: just enough to write a signature and read a certificate ---------------- */

function tlv(tag: number, ...content: Uint8Array[]): Bytes {
  const body = concat(...content);
  const n = body.length;
  let head: number[];
  if (n < 0x80) head = [tag, n];
  else if (n < 0x100) head = [tag, 0x81, n];
  else if (n < 0x10000) head = [tag, 0x82, n >> 8, n & 0xff];
  else head = [tag, 0x83, n >> 16, (n >> 8) & 0xff, n & 0xff];
  return concat(new Uint8Array(head), body);
}

const seq = (...c: Uint8Array[]) => tlv(0x30, ...c);
const set = (...c: Uint8Array[]) => tlv(0x31, ...c);
const octets = (c: Uint8Array) => tlv(0x04, c);
const smallInt = (n: number) => tlv(0x02, new Uint8Array([n]));
const NULL = new Uint8Array([0x05, 0x00]);

function oid(dotted: string): Bytes {
  const parts = dotted.split(".").map(Number);
  const body = [parts[0] * 40 + parts[1]];
  for (const part of parts.slice(2)) {
    const chunk = [part & 0x7f];
    for (let rest = Math.floor(part / 128); rest > 0; rest = Math.floor(rest / 128)) {
      chunk.unshift((rest & 0x7f) | 0x80);
    }
    body.push(...chunk);
  }
  return tlv(0x06, new Uint8Array(body));
}

function utcTime(at: Date): Bytes {
  const p = (n: number) => String(n).padStart(2, "0");
  return tlv(
    0x17,
    text(
      p(at.getUTCFullYear() % 100) +
        p(at.getUTCMonth() + 1) +
        p(at.getUTCDate()) +
        p(at.getUTCHours()) +
        p(at.getUTCMinutes()) +
        p(at.getUTCSeconds()) +
        "Z",
    ),
  );
}

type Node = { tag: number; start: number; body: number; end: number };

function readNode(der: Uint8Array, at: number): Node {
  if (at + 2 > der.length) throw new Error("der: truncated");
  const tag = der[at];
  let n = der[at + 1];
  let body = at + 2;
  if (n & 0x80) {
    const count = n & 0x7f;
    if (count === 0 || count > 3 || body + count > der.length) throw new Error("der: bad length");
    n = 0;
    for (let i = 0; i < count; i++) n = (n << 8) | der[body + i];
    body += count;
  }
  if (body + n > der.length) throw new Error("der: truncated");
  return { tag, start: at, body, end: body + n };
}

function children(der: Uint8Array, parent: Node): Node[] {
  const out: Node[] = [];
  for (let at = parent.body; at < parent.end; ) {
    const node = readNode(der, at);
    out.push(node);
    at = node.end;
  }
  return out;
}

const OID = {
  data: "1.2.840.113549.1.7.1",
  signedData: "1.2.840.113549.1.7.2",
  contentType: "1.2.840.113549.1.9.3",
  messageDigest: "1.2.840.113549.1.9.4",
  signingTime: "1.2.840.113549.1.9.5",
  sha256: "2.16.840.1.101.3.4.2.1",
  rsa: "1.2.840.113549.1.1.1",
  // Subject attributes of a Pass Type ID certificate.
  userId: "0.9.2342.19200300.100.1.1",
  unit: "2.5.4.11",
};

/* ---------------- the certificate ---------------- */

export type PassCertificate = {
  der: Bytes;
  /** The issuer's name and the serial number, as the certificate holds them: they name the signer. */
  issuer: Bytes;
  serial: Bytes;
  /** SubjectPublicKeyInfo: the public half of the key that must sign. */
  publicKey: Bytes;
  notAfter: Date;
  /** «pass.com.tourricon.booking»: the subject's UID. */
  passTypeId: string;
  /** The Team ID: the subject's OU. */
  teamId: string;
};

function certTime(der: Uint8Array, node: Node): Date {
  const s = new TextDecoder().decode(der.subarray(node.body, node.end));
  // UTCTime «YYMMDDHHMMSSZ» (years 1950–2049) or GeneralizedTime «YYYYMMDDHHMMSSZ».
  const full = node.tag === 0x17 ? (Number(s.slice(0, 2)) < 50 ? "20" : "19") + s : s;
  const at = new Date(
    `${full.slice(0, 4)}-${full.slice(4, 6)}-${full.slice(6, 8)}T${full.slice(8, 10)}:${full.slice(10, 12)}:${full.slice(12, 14)}Z`,
  );
  if (Number.isNaN(at.getTime())) throw new Error("certificate: unreadable date");
  return at;
}

export function readCertificate(der: Bytes): PassCertificate {
  const top = readNode(der, 0);
  const [tbs] = children(der, top);
  let fields = children(der, tbs);
  if (fields[0]?.tag === 0xa0) fields = fields.slice(1); // the version
  const [serial, , issuer, validity, subject, publicKey] = fields;
  if (!publicKey || serial.tag !== 0x02 || issuer.tag !== 0x30 || subject.tag !== 0x30) {
    throw new Error("certificate: not an X.509 certificate");
  }
  const raw = (n: Node) => der.slice(n.start, n.end) as Bytes;
  const attribute = (dotted: string): string => {
    const want = hex(oid(dotted));
    for (const rdn of children(der, subject)) {
      for (const pair of children(der, rdn)) {
        const [name, value] = children(der, pair);
        if (name && value && hex(raw(name)) === want) {
          return new TextDecoder().decode(der.subarray(value.body, value.end));
        }
      }
    }
    return "";
  };
  return {
    der,
    issuer: raw(issuer),
    serial: raw(serial),
    publicKey: raw(publicKey),
    notAfter: certTime(der, children(der, validity)[1]),
    passTypeId: attribute(OID.userId),
    teamId: attribute(OID.unit),
  };
}

/* ---------------- the signer ---------------- */

export type PassSigner = {
  certificate: PassCertificate;
  intermediate: Bytes;
  key: CryptoKey;
  passTypeId: string;
  teamId: string;
};

export type SignerProblem =
  | "not_configured"
  | "bad_certificate"
  | "bad_key"
  | "key_mismatch"
  | "expired";

const RSA = { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" } as const;

/**
 * The signer from the function's secrets, or the reason there is none.
 *   WALLET_PASS_CERT   the Pass Type ID certificate, PEM
 *   WALLET_PASS_KEY    its private key, PEM, not encrypted (PKCS #8 or «RSA PRIVATE KEY»)
 *   WALLET_WWDR_CERT   optional: Apple's intermediate, PEM (the built-in one is G4)
 *   WALLET_PASS_TYPE_ID, WALLET_TEAM_ID   optional: when the certificate's subject lacks them
 */
export async function passSigner(
  env: (name: string) => string,
  now: Date = new Date(),
): Promise<{ signer: PassSigner } | { problem: SignerProblem }> {
  const certPem = env("WALLET_PASS_CERT").trim();
  const keyPem = env("WALLET_PASS_KEY").trim();
  if (!certPem || !keyPem) return { problem: "not_configured" };

  let certificate: PassCertificate;
  let intermediate: Bytes;
  try {
    const own = pemBlocks(certPem).find((b) => b.label === "CERTIFICATE");
    const chain = pemBlocks(env("WALLET_WWDR_CERT").trim() || APPLE_WWDR_G4_PEM).find(
      (b) => b.label === "CERTIFICATE",
    );
    if (!own || !chain) return { problem: "bad_certificate" };
    certificate = readCertificate(own.der);
    intermediate = chain.der;
  } catch {
    return { problem: "bad_certificate" };
  }
  const passTypeId = env("WALLET_PASS_TYPE_ID").trim() || certificate.passTypeId;
  const teamId = env("WALLET_TEAM_ID").trim() || certificate.teamId;
  if (!passTypeId.startsWith("pass.") || !teamId) return { problem: "bad_certificate" };
  if (certificate.notAfter.getTime() <= now.getTime()) return { problem: "expired" };

  let key: CryptoKey;
  try {
    const block = pemBlocks(keyPem).find((b) => b.label.endsWith("PRIVATE KEY"));
    if (!block || block.label.startsWith("ENCRYPTED")) return { problem: "bad_key" };
    // «RSA PRIVATE KEY» is the bare key (PKCS #1): Web Crypto wants it wrapped (PKCS #8).
    const pkcs8 =
      block.label === "RSA PRIVATE KEY"
        ? seq(smallInt(0), seq(oid(OID.rsa), NULL), octets(block.der))
        : block.der;
    key = await crypto.subtle.importKey("pkcs8", pkcs8, RSA, false, ["sign"]);
  } catch {
    return { problem: "bad_key" };
  }

  // The key must be the certificate's own: Wallet refuses the pass otherwise,
  // and says nothing about why.
  try {
    const probe = text("tourricon");
    const publicKey = await crypto.subtle.importKey("spki", certificate.publicKey, RSA, false, [
      "verify",
    ]);
    const signature = await crypto.subtle.sign(RSA, key, probe);
    if (!(await crypto.subtle.verify(RSA, publicKey, signature, probe))) {
      return { problem: "key_mismatch" };
    }
  } catch {
    return { problem: "key_mismatch" };
  }
  return { signer: { certificate, intermediate, key, passTypeId, teamId } };
}

/**
 * The detached PKCS #7 (CMS SignedData) signature of the manifest, DER: SHA-256,
 * RSA, with the signing time among the signed attributes — what
 * «openssl smime -sign -binary -outform DER -certfile wwdr.pem» writes.
 */
export async function signManifest(
  manifest: Uint8Array,
  signer: PassSigner,
  now: Date,
): Promise<Bytes> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", manifest as Bytes));
  const algorithm = seq(oid(OID.sha256), NULL);
  // A DER «SET OF» is sorted by its members' bytes.
  const attributes = [
    seq(oid(OID.contentType), set(oid(OID.data))),
    seq(oid(OID.signingTime), set(utcTime(now))),
    seq(oid(OID.messageDigest), set(octets(digest))),
  ].sort((a, b) => {
    for (let i = 0; i < Math.min(a.length, b.length); i++) {
      if (a[i] !== b[i]) return a[i] - b[i];
    }
    return a.length - b.length;
  });
  // Signed as a SET (tag 0x31), stored under the context tag [0].
  const signature = new Uint8Array(await crypto.subtle.sign(RSA, signer.key, set(...attributes)));
  const signerInfo = seq(
    smallInt(1),
    seq(signer.certificate.issuer, signer.certificate.serial),
    algorithm,
    tlv(0xa0, ...attributes),
    seq(oid(OID.rsa), NULL),
    octets(signature),
  );
  const signedData = seq(
    smallInt(1),
    set(algorithm),
    seq(oid(OID.data)), // detached: the manifest travels beside the signature
    tlv(0xa0, signer.certificate.der, signer.intermediate),
    set(signerInfo),
  );
  return seq(oid(OID.signedData), tlv(0xa0, signedData));
}

/* ---------------- the ZIP ---------------- */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff;
  for (const b of bytes) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** A ZIP archive with the files stored as they are (no compression: a pass is a few kilobytes). */
export function zip(files: Record<string, Uint8Array>, at: Date): Bytes {
  const le = (value: number, bytes: number) => {
    const out = new Uint8Array(bytes);
    for (let i = 0; i < bytes; i++) out[i] = (value >>> (8 * i)) & 0xff;
    return out;
  };
  const time = (at.getUTCHours() << 11) | (at.getUTCMinutes() << 5) | (at.getUTCSeconds() >> 1);
  const date =
    ((Math.max(1980, at.getUTCFullYear()) - 1980) << 9) |
    ((at.getUTCMonth() + 1) << 5) |
    at.getUTCDate();
  const local: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const [name, body] of Object.entries(files)) {
    const nameBytes = text(name);
    const common = concat(
      le(20, 2), // version needed
      le(0x0800, 2), // names are UTF-8
      le(0, 2), // stored
      le(time, 2),
      le(date, 2),
      le(crc32(body), 4),
      le(body.length, 4),
      le(body.length, 4),
      le(nameBytes.length, 2),
      le(0, 2), // no extra field
    );
    const header = concat(le(0x04034b50, 4), common, nameBytes);
    local.push(header, body);
    central.push(
      concat(
        le(0x02014b50, 4),
        le(20, 2), // version made by
        common,
        le(0, 2), // no comment
        le(0, 2), // disk
        le(0, 2), // internal attributes
        le(0, 4), // external attributes
        le(offset, 4),
        nameBytes,
      ),
    );
    offset += header.length + body.length;
  }
  const directory = concat(...central);
  const count = Object.keys(files).length;
  return concat(
    ...local,
    directory,
    le(0x06054b50, 4),
    le(0, 2),
    le(0, 2),
    le(count, 2),
    le(count, 2),
    le(directory.length, 4),
    le(offset, 4),
    le(0, 2),
  );
}

/** Reads a ZIP written by `zip` back (the tests, and nothing else). */
export function unzip(archive: Uint8Array): Record<string, Bytes> {
  const view = new DataView(archive.buffer, archive.byteOffset, archive.byteLength);
  const out: Record<string, Bytes> = {};
  for (let at = 0; view.getUint32(at, true) === 0x04034b50; ) {
    const size = view.getUint32(at + 18, true);
    const nameLength = view.getUint16(at + 26, true);
    const extra = view.getUint16(at + 28, true);
    const name = new TextDecoder().decode(archive.subarray(at + 30, at + 30 + nameLength));
    const body = at + 30 + nameLength + extra;
    out[name] = archive.slice(body, body + size) as Bytes;
    at = body + size;
  }
  return out;
}

/* ---------------- what the pass says ---------------- */

/** One element of my_tour_tickets() (supabase/migrations/20261218150000_cc_wallet_tickets.sql). */
export type Ticket = {
  booking_id: string;
  reference: string;
  date: string;
  people: number;
  traveller: string | null;
  tour: { slug: string; title: string };
  duration_hours: number | null;
  meeting: {
    place: string | null;
    time: string | null;
    time_zone: string;
    day_starts_at: string;
    starts_at: string | null;
    lat: number | null;
    lng: number | null;
  };
  ends_at: string | null;
  organizer: {
    name: string | null;
    phone: string | null;
    whatsapp: string | null;
    telegram: string | null;
  };
  version: string;
};

export const PASS_LANGUAGES = ["ru", "en", "ky"] as const;
export type PassLanguage = (typeof PASS_LANGUAGES)[number];

/** The labels of the pass: Wallet picks the phone's language (<lang>.lproj/pass.strings). */
export const PASS_STRINGS: Record<PassLanguage, Record<string, string>> = {
  ru: {
    "label.date": "ДАТА",
    "label.tour": "ТУР",
    "label.time": "СБОР",
    "label.people": "ЧЕЛОВЕК",
    "label.place": "ТОЧКА СБОРА",
    "label.reference": "ЗАЯВКА",
    "label.guide": "Организатор",
    "label.phone": "Телефон",
    "label.whatsapp": "WhatsApp",
    "label.telegram": "Telegram",
    "label.traveller": "На имя",
    "label.booking": "Заявка на сайте",
    "label.note": "Важно",
    "value.note":
      "Билет подтверждает заявку на тур. Оплата — напрямую организатору. Если планы изменились, отмените заявку в приложении Tourricon.",
    "value.time_unknown": "уточните у организатора",
    "value.place_unknown": "уточните у организатора",
    "text.nearby": "Точка сбора тура рядом",
  },
  en: {
    "label.date": "DATE",
    "label.tour": "TOUR",
    "label.time": "MEET AT",
    "label.people": "PEOPLE",
    "label.place": "MEETING POINT",
    "label.reference": "BOOKING",
    "label.guide": "Tour operator",
    "label.phone": "Phone",
    "label.whatsapp": "WhatsApp",
    "label.telegram": "Telegram",
    "label.traveller": "Booked for",
    "label.booking": "Booking on the site",
    "label.note": "Good to know",
    "value.note":
      "This ticket confirms your tour booking. You pay the tour operator directly. If your plans change, cancel the booking in the Tourricon app.",
    "value.time_unknown": "ask the tour operator",
    "value.place_unknown": "ask the tour operator",
    "text.nearby": "The tour's meeting point is nearby",
  },
  ky: {
    "label.date": "КҮНҮ",
    "label.tour": "ТУР",
    "label.time": "ЧОГУЛУУ",
    "label.people": "АДАМ",
    "label.place": "ЧОГУЛУУ ЖЕРИ",
    "label.reference": "ӨТҮНМӨ",
    "label.guide": "Уюштуруучу",
    "label.phone": "Телефон",
    "label.whatsapp": "WhatsApp",
    "label.telegram": "Telegram",
    "label.traveller": "Кимдин атына",
    "label.booking": "Сайттагы өтүнмө",
    "label.note": "Маанилүү",
    "value.note":
      "Билет турга өтүнмөңүздү ырастайт. Төлөм — түз уюштуруучуга. Пландарыңыз өзгөрсө, өтүнмөнү Tourricon тиркемесинен жокко чыгарыңыз.",
    "value.time_unknown": "уюштуруучудан тактаңыз",
    "value.place_unknown": "уюштуруучудан тактаңыз",
    "text.nearby": "Турдун чогулуу жери жакын жерде",
  },
};

/** A .strings file: «"key" = "value";» per line. */
export function stringsFile(strings: Record<string, string>): string {
  const quote = (s: string) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"').replace(/\n/g, "\\n");
  return Object.entries(strings)
    .map(([key, value]) => `"${quote(key)}" = "${quote(value)}";\n`)
    .join("");
}

const HOUR = 3600_000;
const isoSeconds = (at: Date) => at.toISOString().replace(/\.\d{3}Z$/, "Z");

/** The site's teal (AccentColor of the app, #0F6E74) with white text. */
export const PASS_COLORS = {
  backgroundColor: "rgb(15, 110, 116)",
  foregroundColor: "rgb(255, 255, 255)",
  labelColor: "rgb(196, 232, 233)",
};

/**
 * pass.json of a booking. An event ticket: it has a day, an hour and a place,
 * and Wallet shows such a pass on the lock screen by `relevantDate` and
 * `locations` — which is the point of having it.
 */
export function passJson(
  ticket: Ticket,
  identity: { passTypeId: string; teamId: string },
  siteOrigin = "https://tourricon.com",
): Record<string, unknown> {
  const { meeting, organizer } = ticket;
  const dayStart = new Date(meeting.day_starts_at);
  const startsAt = meeting.starts_at ? new Date(meeting.starts_at) : null;
  // No hour from the organizer: the pass comes up on the morning of the day.
  const relevant = startsAt ?? new Date(dayStart.getTime() + 7 * HOUR);
  const end = ticket.ends_at
    ? new Date(ticket.ends_at)
    : new Date(dayStart.getTime() + 24 * HOUR + (ticket.duration_hours ?? 0) * HOUR);
  // Kept two more days, then Wallet moves it to the expired passes.
  const expires = new Date(Math.max(end.getTime(), dayStart.getTime() + 24 * HOUR) + 48 * HOUR);

  const back: Record<string, unknown>[] = [];
  const add = (key: string, value: string | null | undefined, extra: object = {}) => {
    if (value) back.push({ key, label: `label.${key}`, value, ...extra });
  };
  add("guide", organizer.name);
  add("phone", organizer.phone, { dataDetectorTypes: ["PKDataDetectorTypePhoneNumber"] });
  const whatsapp = (organizer.whatsapp ?? "").replace(/\D/g, "");
  add("whatsapp", whatsapp ? `https://wa.me/${whatsapp}` : null, {
    dataDetectorTypes: ["PKDataDetectorTypeLink"],
  });
  const telegram = (organizer.telegram ?? "").replace(/^[@\s]+|\s+$/g, "");
  add("telegram", telegram ? `https://t.me/${telegram}` : null, {
    dataDetectorTypes: ["PKDataDetectorTypeLink"],
  });
  add("traveller", ticket.traveller);
  add("booking", `${siteOrigin}/account/bookings?id=${ticket.booking_id}`, {
    dataDetectorTypes: ["PKDataDetectorTypeLink"],
  });
  back.push({ key: "note", label: "label.note", value: "value.note" });

  const pass: Record<string, unknown> = {
    formatVersion: 1,
    passTypeIdentifier: identity.passTypeId,
    teamIdentifier: identity.teamId,
    // One pass per booking: adding it again replaces the one in Wallet.
    serialNumber: ticket.booking_id,
    organizationName: "Tourricon",
    description: ticket.tour.title,
    logoText: "Tourricon",
    ...PASS_COLORS,
    relevantDate: isoSeconds(relevant),
    expirationDate: isoSeconds(expires),
    // The app compares it with my_tour_tickets().version: «the ticket is out of date».
    userInfo: { version: ticket.version },
    eventTicket: {
      headerFields: [
        {
          key: "date",
          label: "label.date",
          // Noon UTC shown without converting to the phone's zone: the day
          // stays the trip's day wherever the phone is.
          value: `${ticket.date}T12:00:00Z`,
          dateStyle: "PKDateStyleMedium",
          timeStyle: "PKDateStyleNone",
          ignoresTimeZone: true,
        },
      ],
      primaryFields: [{ key: "tour", label: "label.tour", value: ticket.tour.title }],
      secondaryFields: [
        // The clock of the meeting point, as the organizer wrote it.
        { key: "time", label: "label.time", value: meeting.time ?? "value.time_unknown" },
        {
          key: "people",
          label: "label.people",
          value: ticket.people,
          textAlignment: "PKTextAlignmentRight",
        },
      ],
      auxiliaryFields: [
        { key: "place", label: "label.place", value: meeting.place ?? "value.place_unknown" },
        {
          key: "reference",
          label: "label.reference",
          value: ticket.reference,
          textAlignment: "PKTextAlignmentRight",
        },
      ],
      backFields: back,
    },
  };
  if (meeting.lat != null && meeting.lng != null) {
    pass.locations = [
      { latitude: meeting.lat, longitude: meeting.lng, relevantText: "text.nearby" },
    ];
    pass.maxDistance = 500;
  }
  return pass;
}

/** Every file of the pass but the manifest and the signature. */
export function passFiles(pass: Record<string, unknown>): Record<string, Bytes> {
  const files: Record<string, Bytes> = { "pass.json": text(JSON.stringify(pass)) };
  for (const [name, base64] of Object.entries(PASS_IMAGES)) files[name] = fromBase64(base64);
  for (const language of PASS_LANGUAGES) {
    files[`${language}.lproj/pass.strings`] = text(stringsFile(PASS_STRINGS[language]));
  }
  return files;
}

export async function manifestOf(files: Record<string, Uint8Array>): Promise<Bytes> {
  const sums: Record<string, string> = {};
  for (const [name, body] of Object.entries(files)) {
    sums[name] = hex(new Uint8Array(await crypto.subtle.digest("SHA-1", body as Bytes)));
  }
  return text(JSON.stringify(sums));
}

/** The .pkpass of a ticket: the files, their manifest, its signature, zipped. */
export async function buildPkpass(
  ticket: Ticket,
  signer: PassSigner,
  now: Date = new Date(),
  siteOrigin?: string,
): Promise<Bytes> {
  const files = passFiles(passJson(ticket, signer, siteOrigin));
  const manifest = await manifestOf(files);
  const signature = await signManifest(manifest, signer, now);
  return zip({ ...files, "manifest.json": manifest, signature }, now);
}
