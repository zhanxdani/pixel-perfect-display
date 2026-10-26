import { createFileRoute } from "@tanstack/react-router";
import { CompletedPage } from "@/components/account/pages/CompletedPage";
import en from "@/i18n/en";

export const Route = createFileRoute("/en/account/completed")({
  head: () => ({
    meta: [
      { title: `${en.cabinet.account.completed.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CompletedPage,
});
