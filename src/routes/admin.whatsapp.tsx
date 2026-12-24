import { createFileRoute } from "@tanstack/react-router";
import { WhatsAppSetupPage } from "@/components/admin/WhatsAppSetup";
import { staffHead } from "@/lib/seo";

export const Route = createFileRoute("/admin/whatsapp")({
  head: staffHead((s) => `${s.admin.whatsapp.title} — Tourricon`),
  component: WhatsAppSetupPage,
});
