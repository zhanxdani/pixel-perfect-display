import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { MyContestsPage } from "@/components/account/pages/MyContestsPage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/en/account/contests")({
  head: () => ({
    meta: [{ title: `${dictionary("en").contests.cabinet.title} — Tourricon` }, noindex()],
  }),
  component: MyContestsPage,
});
