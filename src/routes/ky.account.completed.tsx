import { createFileRoute } from "@tanstack/react-router";
import { CompletedPage } from "@/components/account/pages/CompletedPage";
import ky from "@/i18n/ky";

export const Route = createFileRoute("/ky/account/completed")({
  head: () => ({
    meta: [
      { title: `${ky.cabinet.account.completed.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: CompletedPage,
});
