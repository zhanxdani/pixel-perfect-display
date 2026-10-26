import { createFileRoute } from "@tanstack/react-router";
import { CompletedPage } from "@/components/account/pages/CompletedPage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/account/completed")({
  head: () => ({
    meta: [
      { title: `${ru.cabinet.account.completed.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CompletedPage,
});
