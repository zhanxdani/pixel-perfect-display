// What leaves for PostHog has no search text and no tokens of an address
// (src/lib/cleanUrls.ts, docs/carousels.md, «Аналитика»):
//   node --test e2e/support/clean-urls.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { cleanUrl, withCleanUrls } from "../../src/lib/cleanUrls.ts";

test("an address keeps its page and the marks of a campaign only", () => {
  const cases = {
    "https://tourricon.com/tours?q=аллергия+на+орехи&sort=price": "https://tourricon.com/tours",
    "https://tourricon.com/?utm_source=card&ref=nurbek&utm_campaign=expo":
      "https://tourricon.com/?utm_source=card&utm_campaign=expo",
    "https://tourricon.com/account#access_token=secret": "https://tourricon.com/account",
    "/tours?q=ат#map": "/tours",
    "https://tourricon.com/en/tours/ala-archa": "https://tourricon.com/en/tours/ala-archa",
    // Whoever has the code of a trip with friends joins it.
    "https://tourricon.com/trips/K7QW2M?from=chat": "https://tourricon.com/trips/:code",
    "https://tourricon.com/ky/trips/K7QW2M": "https://tourricon.com/ky/trips/:code",
    "/en/trips/K7QW2M": "/en/trips/:code",
    "/trips/K7QW2M/": "/trips/:code/",
    "/trips": "/trips",
  };
  for (const [from, to] of Object.entries(cases)) assert.equal(cleanUrl(from), to);
});

test("words that are not an address stay as they are", () => {
  for (const s of ["catalog", "$direct", "Можно с собакой?", "a/b?c", ""])
    assert.equal(cleanUrl(s), s);
});

test("an event: every address in it, however deep, and the event itself is not changed", () => {
  const q = "https://tourricon.com/tours?q=ат";
  const event = {
    event: "$pageview",
    uuid: "1",
    timestamp: new Date(0),
    properties: {
      token: "phc_x",
      $current_url: q,
      $referrer: q,
      $session_entry_url: q,
      count: 3,
      nothing: null,
      $set_once: { $initial_current_url: q },
      $heatmap_data: { [q]: [{ x: 1 }] },
    },
    $set_once: { $initial_current_url: q, $initial_referrer: "$direct" },
  };
  const before = structuredClone(event);
  const sent = withCleanUrls(event);
  assert.deepEqual(event, before);
  assert.ok(!JSON.stringify(sent).includes("ат"), JSON.stringify(sent));
  assert.equal(sent.properties.token, "phc_x");
  assert.equal(sent.properties.count, 3);
  assert.equal(sent.properties.nothing, null);
  assert.equal(sent.properties.$current_url, "https://tourricon.com/tours");
  assert.deepEqual(sent.properties.$heatmap_data, { "https://tourricon.com/tours": [{ x: 1 }] });
  assert.deepEqual(sent.timestamp, event.timestamp);
});

test("no event stays no event", () => assert.equal(withCleanUrls(null), null));
