import { createFileRoute } from "@tanstack/react-router";
import { EsimPage } from "@/components/pages/ExtraPages";
import { extraHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/esim")({
  head: () => extraHead("ru", "esim"),
  component: EsimPage,
});
