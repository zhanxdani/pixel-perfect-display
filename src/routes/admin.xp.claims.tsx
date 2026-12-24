import { createFileRoute } from "@tanstack/react-router";
import { XpClaimsAdmin } from "@/components/admin/xpClaims/XpClaimsAdmin";
import { staffHead } from "@/lib/seo";

export const Route = createFileRoute("/admin/xp/claims")({
  head: staffHead((s) => `${s.admin.xpClaims.title} — Tourricon`),
  component: XpClaimsAdmin,
});
