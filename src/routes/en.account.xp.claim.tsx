import { createFileRoute } from "@tanstack/react-router";
import { XpClaimFormPage } from "@/components/account/pages/XpClaimFormPage";
import en from "@/i18n/en";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/en/account/xp/claim")({
  head: () => ({
    meta: [{ title: `${en.xpClaims.formTitle} — Tourricon` }, noindex()],
  }),
  component: XpClaimFormPage,
});
