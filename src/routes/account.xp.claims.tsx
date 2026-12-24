import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { MyXpClaimsPage } from "@/components/account/pages/MyXpClaimsPage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/account/xp/claims")({
  head: () => ({
    meta: [{ title: `${dictionary("ru").xpClaims.listTitle} — Tourricon` }, noindex()],
  }),
  component: MyXpClaimsPage,
});
