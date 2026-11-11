#!/usr/bin/env node
// IndexNow: tells Yandex and Bing that pages changed (docs/seo.md, «IndexNow»).
// The key file https://tourricon.app/<INDEXNOW_KEY>.txt is served by
// src/server.ts when INDEXNOW_KEY is set for the site.
//
//   INDEXNOW_KEY=<key> node scripts/indexnow.mjs https://tourricon.app/tours/<slug> …
//   INDEXNOW_KEY=<key> node scripts/indexnow.mjs --sitemap      every URL of the sitemaps
//   … --dry-run                                                 print, send nothing
//
// Node 20+, no dependencies. Up to 10 000 URLs per request (the protocol's limit).

const SITE = process.env.SITE_URL?.replace(/\/+$/, "") || "https://tourricon.com";
const KEY = process.env.INDEXNOW_KEY?.trim();
const ENDPOINTS = ["https://yandex.com/indexnow", "https://api.indexnow.org/indexnow"];
const BATCH = 10_000;

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");

if (!KEY) {
  console.error("Set INDEXNOW_KEY (the same key as the site's).");
  process.exit(1);
}

/** Every <loc> of the sitemap index and of the sitemaps it lists. */
async function sitemapUrls() {
  const locs = (xml) =>
    [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replaceAll("&#38;", "&"));
  const index = await (await fetch(`${SITE}/sitemap.xml`)).text();
  const urls = [];
  for (const sitemap of locs(index)) urls.push(...locs(await (await fetch(sitemap)).text()));
  return urls;
}

const urls = args.includes("--sitemap")
  ? await sitemapUrls()
  : args.filter((a) => !a.startsWith("--"));
if (!urls.length) {
  console.error("No URLs: pass them as arguments or use --sitemap.");
  process.exit(1);
}
const host = new URL(SITE).host;
const foreign = urls.filter((u) => new URL(u).host !== host);
if (foreign.length) {
  console.error(`Only ${host} URLs can be sent with this key:`, foreign.slice(0, 5));
  process.exit(1);
}

for (let i = 0; i < urls.length; i += BATCH) {
  const body = {
    host,
    key: KEY,
    keyLocation: `${SITE}/${KEY}.txt`,
    urlList: urls.slice(i, i + BATCH),
  };
  if (dryRun) {
    console.log(JSON.stringify(body, null, 2));
    continue;
  }
  for (const endpoint of ENDPOINTS) {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify(body),
    });
    // 200 and 202 mean accepted; 422 — a URL is not on the key's host; 403 — the key file was not found.
    console.log(`${endpoint}: ${res.status} ${res.statusText} (${body.urlList.length} URLs)`);
  }
}
