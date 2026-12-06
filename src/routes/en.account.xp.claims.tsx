import { createFileRoute } from "@tanstack/react-router";
import { MyXpClaimsPage } from "@/components/account/pages/MyXpClaimsPage";
import en from "@/i18n/en";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/en/account/xp/claims")({
  head: () => ({
    meta: [{ title: `${en.xpClaims.listTitle} — Tourricon` }, noindex()],
  }),
  component: MyXpClaimsPage,
});
