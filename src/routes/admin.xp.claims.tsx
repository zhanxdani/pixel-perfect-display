import { createFileRoute } from "@tanstack/react-router";
import { XpClaimsAdmin } from "@/components/admin/xpClaims/XpClaimsAdmin";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/admin/xp/claims")({
  head: () => ({ meta: [{ title: `${ru.admin.xpClaims.title} — Tourricon` }, noindex()] }),
  component: XpClaimsAdmin,
});
