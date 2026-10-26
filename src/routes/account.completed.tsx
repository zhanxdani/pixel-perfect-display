import { createFileRoute } from "@tanstack/react-router";
import { CompletedPage } from "@/components/account/pages/CompletedPage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/account/completed")({
  head: () => ({
    meta: [{ title: `${ru.cabinet.account.completed.title} — Tourricon` }, noindex()],
  }),
  component: CompletedPage,
});
