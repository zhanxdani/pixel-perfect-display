import { createFileRoute } from "@tanstack/react-router";
import { AccountLayout } from "@/components/account/pages/AccountLayout";
import en from "@/i18n/en";
import { noindex } from "@/lib/seo";

// The traveller's cabinet in English (docs/i18n.md); the same pages as /account.
export const Route = createFileRoute("/en/account")({
  head: () => ({
    meta: [{ title: `${en.cabinet.account.title} — Tourricon` }, noindex()],
  }),
  component: AccountLayout,
});
