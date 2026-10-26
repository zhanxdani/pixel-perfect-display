import { createFileRoute } from "@tanstack/react-router";
import { MyContestsPage } from "@/components/account/pages/MyContestsPage";
import ky from "@/i18n/ky";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/ky/account/contests")({
  head: () => ({
    meta: [{ title: `${ky.contests.cabinet.title} — Tourricon` }, noindex()],
  }),
  component: MyContestsPage,
});
