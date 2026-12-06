import { createFileRoute } from "@tanstack/react-router";
import { MyXpClaimsPage } from "@/components/account/pages/MyXpClaimsPage";
import ky from "@/i18n/ky";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/ky/account/xp/claims")({
  head: () => ({
    meta: [{ title: `${ky.xpClaims.listTitle} — Tourricon` }, noindex()],
  }),
  component: MyXpClaimsPage,
});
