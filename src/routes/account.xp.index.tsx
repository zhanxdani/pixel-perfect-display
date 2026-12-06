import { createFileRoute } from "@tanstack/react-router";
import { XpPage } from "@/components/account/pages/XpPage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

// «Опыт и награды» (docs/xp.md): behind the flag «battle».
export const Route = createFileRoute("/account/xp/")({
  head: () => ({
    meta: [{ title: `${ru.xp.page.title} — Tourricon` }, noindex()],
  }),
  component: XpPage,
});
