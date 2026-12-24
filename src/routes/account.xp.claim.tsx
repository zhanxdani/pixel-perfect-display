import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { XpClaimFormPage } from "@/components/account/pages/XpClaimFormPage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/account/xp/claim")({
  head: () => ({
    meta: [{ title: `${dictionary("ru").xpClaims.formTitle} — Tourricon` }, noindex()],
  }),
  component: XpClaimFormPage,
});
