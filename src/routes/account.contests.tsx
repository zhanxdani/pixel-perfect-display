import { createFileRoute } from "@tanstack/react-router";
import { MyContestsPage } from "@/components/account/pages/MyContestsPage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/account/contests")({
  head: () => ({
    meta: [
      { title: `${ru.contests.cabinet.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: MyContestsPage,
});
