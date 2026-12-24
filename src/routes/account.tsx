import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { AccountLayout } from "@/components/account/pages/AccountLayout";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/account")({
  head: () => ({
    meta: [{ title: `${dictionary("ru").cabinet.account.title} — Tourricon` }, noindex()],
  }),
  component: AccountLayout,
});
