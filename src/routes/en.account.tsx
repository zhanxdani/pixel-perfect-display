import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { AccountLayout } from "@/components/account/pages/AccountLayout";
import { noindex } from "@/lib/seo";

// The traveller's cabinet in English (docs/i18n.md); the same pages as /account.
export const Route = createFileRoute("/en/account")({
  head: () => ({
    meta: [{ title: `${dictionary("en").cabinet.account.title} — Tourricon` }, noindex()],
  }),
  component: AccountLayout,
});
