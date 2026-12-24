import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { CompletedPage } from "@/components/account/pages/CompletedPage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/en/account/completed")({
  head: () => ({
    meta: [{ title: `${dictionary("en").cabinet.account.completed.title} — Tourricon` }, noindex()],
  }),
  component: CompletedPage,
});
