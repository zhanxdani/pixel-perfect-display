import { createFileRoute } from "@tanstack/react-router";
import { AccountLayout } from "@/components/account/pages/AccountLayout";
import ky from "@/i18n/ky";
import { noindex } from "@/lib/seo";

// The traveller's cabinet in Kyrgyz (docs/i18n.md); the same pages as /account.
export const Route = createFileRoute("/ky/account")({
  head: () => ({
    meta: [{ title: `${ky.cabinet.account.title} — Tourricon` }, noindex()],
  }),
  component: AccountLayout,
});
