/**
 * The visitor's bucket (docs/flags.md, «Корзина»): a number 0–99 that puts a
 * browser in or out of a flag rolled out to a share of visitors.
 *
 * The server sets it with the first page it sends (src/start.ts) and draws
 * that page with it already; the page carries it on <html data-bucket>, so
 * the browser decides exactly like the server did, even with cookies blocked.
 * A year, SameSite=Lax; one per browser, not per account.
 */

export const BUCKET_COOKIE = "tourricon_bucket";
export const BUCKET_ATTR = "data-bucket";
export const BUCKET_MAX_AGE = 60 * 60 * 24 * 365;

/** A bucket written as text (a cookie's value, an attribute); null — none or not 0–99. */
export function parseBucket(value: string | null | undefined): number | null {
  if (!value || !/^\d{1,2}$/.test(value)) return null;
  return Number(value);
}

/**
 * The bucket in a Cookie header (or document.cookie), or in the Set-Cookie
 * headers of a response being made (joined by «, »); null — none.
 */
export function bucketFromCookie(cookies: string | null | undefined): number | null {
  const m = new RegExp(`(?:^|[;,]\\s*)${BUCKET_COOKIE}=([^;,]*)`).exec(cookies ?? "");
  return m ? parseBucket(m[1]) : null;
}

/** A new bucket, evenly 0–99. */
export function newBucket(): number {
  const n = new Uint32Array(1);
  // Values above the last whole hundred would make the low buckets likelier.
  do crypto.getRandomValues(n);
  while (n[0]! >= 4_294_967_200);
  return n[0]! % 100;
}

/**
 * Where a flag's share starts for this bucket: the bucket shifted by the
 * flag's key, so a 10 % rollout of one flag and of another reach different
 * visitors. Raising the share only adds visitors: whoever was in stays in.
 */
export function bucketSlot(bucket: number, key: string): number {
  let shift = 0;
  for (let i = 0; i < key.length; i++) shift = (shift * 31 + key.charCodeAt(i)) % 100;
  return (bucket + shift) % 100;
}
