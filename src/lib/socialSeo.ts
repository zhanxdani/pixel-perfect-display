import { dictionary, localePath, type SiteLang } from "@/i18n";
import { alternates, noindex, seo } from "@/lib/seo";
import type { GroupTrip, TravellerProfile } from "@/lib/social";

/*
 * Heads of the social pages (docs/social.md). A traveller profile is indexed
 * only when its owner shows «Пройденные» to everyone, and then without the
 * private parts: the server reads it as a guest. Not in the sitemap
 * (docs/seo.md). A group trip is never indexed.
 */

export function profileHead(
  lang: SiteLang,
  username: string,
  data: TravellerProfile | null | undefined,
) {
  const d = dictionary(lang);
  if (!data) {
    return {
      meta: [{ title: `${d.social.profile.notFoundTitle} — Tourricon` }, noindex("noindex,follow")],
    };
  }
  const name = data.user.name || `@${username}`;
  const path = `/u/${encodeURIComponent(data.user.username ?? username)}`;
  const title = d.social.profile.seoTitle
    .replace("{name}", name)
    .replace("{username}", data.user.username ?? username);
  return {
    meta: seo({
      title,
      description: d.social.profile.seoDescription.replace("{name}", name),
      path: localePath(lang, path),
      image: data.user.avatar_url,
      imageAlt: name,
      lang,
      robots: data.indexable ? "index,follow" : "noindex,nofollow",
    }),
    links: data.indexable ? alternates(path, lang) : [],
  };
}

export function tripHead(lang: SiteLang, data: GroupTrip | null | undefined) {
  const d = dictionary(lang);
  if (!data) {
    return { meta: [{ title: `${d.social.trips.notFoundTitle} — Tourricon` }, noindex()] };
  }
  return {
    meta: [
      { title: `${d.social.trips.seoTitle.replace("{tour}", data.tour.title)} — Tourricon` },
      noindex(),
    ],
  };
}
