import { createFileRoute } from "@tanstack/react-router";
import { EsimPage } from "@/components/pages/ExtraPages";
import { validateEsimSearch } from "@/lib/esim";
import { extraHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/esim")({
  validateSearch: validateEsimSearch,
  head: () => extraHead("ru", "esim"),
  component: EsimPage,
});
