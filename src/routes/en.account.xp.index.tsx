import { createFileRoute } from "@tanstack/react-router";
import { XpPage } from "@/components/account/pages/XpPage";
import en from "@/i18n/en";
import { noindex } from "@/lib/seo";

// «Опыт и награды» (docs/xp.md): behind the flag «battle».
export const Route = createFileRoute("/en/account/xp/")({
  head: () => ({
    meta: [{ title: `${en.xp.page.title} — Tourricon` }, noindex()],
  }),
  component: XpPage,
});
