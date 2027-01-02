/**
 * Addresses for analytics without what a person typed (docs/carousels.md,
 * «Аналитика»): the search text is in the address of the catalog (/tours?q=…),
 * a friend's nick in ?ref=, a sign-in token in the fragment. What stays is the
 * page and the marks of a campaign (utm_…, docs/investors.md). No imports:
 * e2e/support/clean-urls.test.mjs reads this file in Node.
 */
const ADDRESS = /^(?:[a-z][a-z\d+.-]*:\/\/|\/)[^\s?#]*(?=[?#])/i;

/** The address without its query and fragment, except utm_…; any other text as it is. */
export function cleanUrl(value: string): string {
  const page = ADDRESS.exec(value)?.[0];
  if (page === undefined) return value;
  const query = value.slice(page.length).split("#")[0]!.slice(1);
  const marks = query.split("&").filter((p) => /^utm_[a-z]+=/i.test(p));
  return marks.length ? `${page}?${marks.join("&")}` : page;
}

/** A copy of an event with every address in it cleaned, in names and values, however deep. */
export function withCleanUrls<T>(value: T): T {
  if (typeof value === "string") return cleanUrl(value) as T;
  if (Array.isArray(value)) return value.map(withCleanUrls) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype) {
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [cleanUrl(k), withCleanUrls(v)]),
    ) as T;
  }
  return value;
}
