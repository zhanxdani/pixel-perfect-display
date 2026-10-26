import { createFileRoute } from "@tanstack/react-router";
import { MyContestsPage } from "@/components/account/pages/MyContestsPage";
import en from "@/i18n/en";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/en/account/contests")({
  head: () => ({
    meta: [{ title: `${en.contests.cabinet.title} — Tourricon` }, noindex()],
  }),
  component: MyContestsPage,
});
