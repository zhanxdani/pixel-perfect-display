import { createFileRoute } from "@tanstack/react-router";
import { MyXpClaimsPage } from "@/components/account/pages/MyXpClaimsPage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/account/xp/claims")({
  head: () => ({
    meta: [{ title: `${ru.xpClaims.listTitle} — Tourricon` }, noindex()],
  }),
  component: MyXpClaimsPage,
});
