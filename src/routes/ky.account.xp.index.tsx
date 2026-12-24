import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { XpPage } from "@/components/account/pages/XpPage";
import { noindex } from "@/lib/seo";

// «Опыт и награды» (docs/xp.md): behind the flag «battle».
export const Route = createFileRoute("/ky/account/xp/")({
  head: () => ({
    meta: [{ title: `${dictionary("ky").xp.page.title} — Tourricon` }, noindex()],
  }),
  component: XpPage,
});
