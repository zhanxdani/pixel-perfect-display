import { createFileRoute, notFound } from "@tanstack/react-router";
import { AchievementOgCard } from "@/components/xp/AchievementOgCard";
import { noindex } from "@/lib/seo";

// The link previews of the achievement pages, for scripts/og-achievements.mjs
// (docs/xp.md, «Превью ссылки»): `vite dev` only — a production build answers
// 404 and leaves the card out of the bundle.
export const Route = createFileRoute("/dev/og")({
  validateSearch: (s: Record<string, unknown>): { code: string; lang: string } => ({
    code: typeof s["code"] === "string" ? s["code"] : "_default",
    lang: typeof s["lang"] === "string" ? s["lang"] : "ru",
  }),
  beforeLoad: () => {
    if (!import.meta.env.DEV) throw notFound();
  },
  head: () => ({ meta: [{ title: "Превью достижения" }, noindex()] }),
  component: import.meta.env.DEV ? Og : () => null,
});

function Og() {
  const { code, lang } = Route.useSearch();
  return <AchievementOgCard code={code} lang={lang} />;
}
