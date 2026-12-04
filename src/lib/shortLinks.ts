/**
 * Short links printed on business cards (docs/investors.md): a QR code with
 * tourricon.com/g or /i stays small and readable, and the page it opens can
 * change without reprinting the cards. The redirect carries UTM tags, so the
 * analytics shows how many people came from each card.
 */
export const SHORT_LINKS = {
  /** The card for tour organizers → «Организаторам». */
  organizers: { to: "/for-organizers", campaign: "card-organizers" },
  /** The card for investors → «Инвесторам». */
  investors: { to: "/investors", campaign: "card-investors" },
} as const;

export type ShortLink = keyof typeof SHORT_LINKS;

/** Where a short link sends the browser: the page plus the UTM tags of the card. */
export function shortLinkTarget(name: ShortLink): string {
  const { to, campaign } = SHORT_LINKS[name];
  const params = new URLSearchParams({
    utm_source: "business-card",
    utm_medium: "print",
    utm_campaign: campaign,
  });
  return `${to}?${params}`;
}

/** The GET handler of /g and /i: a temporary redirect (the target may change) that is never cached. */
export function shortLink(name: ShortLink) {
  return () =>
    new Response(null, {
      status: 302,
      headers: { location: shortLinkTarget(name), "cache-control": "no-store" },
    });
}
