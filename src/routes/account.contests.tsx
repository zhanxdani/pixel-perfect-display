import { createFileRoute } from "@tanstack/react-router";
import { MyContestsPage } from "@/components/account/pages/MyContestsPage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/account/contests")({
  head: () => ({
    meta: [{ title: `${ru.contests.cabinet.title} — Tourricon` }, noindex()],
  }),
  component: MyContestsPage,
});
