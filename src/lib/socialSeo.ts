import { dictionary, localePath, type SiteLang } from "@/i18n";
import { alternates, noindex, seo } from "@/lib/seo";
import type { GroupTrip, TravellerProfile } from "@/lib/social";
import { achievementOgPath, type AchievementPage } from "@/lib/xpSocial";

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

/**
 * The achievement page /u/<ник>/a/<код> (docs/xp.md): the preview is the
 * picture drawn in advance for the achievement, 1200×630, without the nick —
 * the nick is in the title. Never indexed: a person's page, there for links.
 */
export function achievementHead(lang: SiteLang, data: AchievementPage | null | undefined) {
  const d = dictionary(lang);
  // Not read yet: no «not found» in the tab of a page the browser asks for again.
  if (data === undefined) return { meta: [{ title: "Tourricon" }, noindex()] };
  if (!data) return { meta: [{ title: `${d.notFound.title} — Tourricon` }, noindex()] };
  const title = d.xpSocial.page.title.replace("{name}", data.name).replace("{nick}", data.username);
  return {
    meta: seo({
      title,
      description: [data.description, d.xpSocial.page.cta].filter(Boolean).join(" "),
      path: localePath(
        lang,
        `/u/${encodeURIComponent(data.username)}/a/${encodeURIComponent(data.code)}`,
      ),
      image: achievementOgPath(data.code, lang),
      imageAlt: data.name,
      imageWidth: 1200,
      imageHeight: 630,
      lang,
      robots: "noindex,follow",
    }),
  };
}
