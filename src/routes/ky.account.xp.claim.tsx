import { createFileRoute } from "@tanstack/react-router";
import { XpClaimFormPage } from "@/components/account/pages/XpClaimFormPage";
import ky from "@/i18n/ky";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/ky/account/xp/claim")({
  head: () => ({
    meta: [{ title: `${ky.xpClaims.formTitle} — Tourricon` }, noindex()],
  }),
  component: XpClaimFormPage,
});
