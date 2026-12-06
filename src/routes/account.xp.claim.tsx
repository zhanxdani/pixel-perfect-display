import { createFileRoute } from "@tanstack/react-router";
import { XpClaimFormPage } from "@/components/account/pages/XpClaimFormPage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/account/xp/claim")({
  head: () => ({
    meta: [{ title: `${ru.xpClaims.formTitle} — Tourricon` }, noindex()],
  }),
  component: XpClaimFormPage,
});
