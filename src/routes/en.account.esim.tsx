import { createFileRoute } from "@tanstack/react-router";
import { MyEsimsPage } from "@/components/account/pages/MyEsimsPage";
import en from "@/i18n/en";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/en/account/esim")({
  validateSearch: (search: Record<string, unknown>): { id?: string } =>
    typeof search["id"] === "string" ? { id: search["id"] } : {},
  head: () => ({
    meta: [{ title: en.esim.my.seoTitle }, noindex()],
  }),
  component: MyEsimsPage,
});
