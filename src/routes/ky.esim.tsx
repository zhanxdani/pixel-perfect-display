import { createFileRoute } from "@tanstack/react-router";
import { EsimPage } from "@/components/pages/ExtraPages";
import { validateEsimSearch } from "@/lib/esim";
import { extraHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/ky/esim")({
  validateSearch: validateEsimSearch,
  head: () => extraHead("ky", "esim"),
  component: EsimPage,
});
