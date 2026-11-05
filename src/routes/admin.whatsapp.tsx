import { createFileRoute } from "@tanstack/react-router";
import { WhatsAppSetupPage } from "@/components/admin/WhatsAppSetup";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/admin/whatsapp")({
  head: () => ({ meta: [{ title: `${ru.admin.whatsapp.title} — Tourricon` }, noindex()] }),
  component: WhatsAppSetupPage,
});
