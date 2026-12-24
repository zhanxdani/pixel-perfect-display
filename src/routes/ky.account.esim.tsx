import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { MyEsimsPage } from "@/components/account/pages/MyEsimsPage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/ky/account/esim")({
  validateSearch: (search: Record<string, unknown>): { id?: string } =>
    typeof search["id"] === "string" ? { id: search["id"] } : {},
  head: () => ({
    meta: [{ title: dictionary("ky").esim.my.seoTitle }, noindex()],
  }),
  component: MyEsimsPage,
});
