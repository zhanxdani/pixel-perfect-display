import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { XpPage } from "@/components/account/pages/XpPage";
import { noindex } from "@/lib/seo";

// «Опыт и награды» (docs/xp.md): behind the flag «battle».
export const Route = createFileRoute("/en/account/xp/")({
  head: () => ({
    meta: [{ title: `${dictionary("en").xp.page.title} — Tourricon` }, noindex()],
  }),
  component: XpPage,
});
