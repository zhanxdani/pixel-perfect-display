import { createFileRoute } from "@tanstack/react-router";
import { EsimAdminPage } from "@/components/admin/esim/EsimAdmin";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/admin/esim")({
  head: () => ({ meta: [{ title: `${ru.admin.esim.title} — Tourricon` }, noindex()] }),
  component: EsimAdminPage,
});
