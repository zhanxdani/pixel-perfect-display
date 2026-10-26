import { createFileRoute } from "@tanstack/react-router";
import { EsimPage } from "@/components/pages/ExtraPages";
import { extraHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/ky/esim")({
  head: () => extraHead("ky", "esim"),
  component: EsimPage,
});
