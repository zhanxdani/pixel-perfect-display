import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { XpClaimFormPage } from "@/components/account/pages/XpClaimFormPage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/ky/account/xp/claim")({
  head: () => ({
    meta: [{ title: `${dictionary("ky").xpClaims.formTitle} — Tourricon` }, noindex()],
  }),
  component: XpClaimFormPage,
});
