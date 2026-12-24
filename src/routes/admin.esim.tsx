import { createFileRoute } from "@tanstack/react-router";
import { EsimAdminPage } from "@/components/admin/esim/EsimAdmin";
import { staffHead } from "@/lib/seo";

export const Route = createFileRoute("/admin/esim")({
  head: staffHead((s) => `${s.admin.esim.title} — Tourricon`),
  component: EsimAdminPage,
});
