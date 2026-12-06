import { createFileRoute } from "@tanstack/react-router";
import { XpPage } from "@/components/account/pages/XpPage";
import ky from "@/i18n/ky";
import { noindex } from "@/lib/seo";

// «Опыт и награды» (docs/xp.md): behind the flag «battle».
export const Route = createFileRoute("/ky/account/xp/")({
  head: () => ({
    meta: [{ title: `${ky.xp.page.title} — Tourricon` }, noindex()],
  }),
  component: XpPage,
});
