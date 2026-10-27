import { createFileRoute } from "@tanstack/react-router";
import { MyEsimsPage } from "@/components/account/pages/MyEsimsPage";
import ky from "@/i18n/ky";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/ky/account/esim")({
  validateSearch: (search: Record<string, unknown>): { id?: string } =>
    typeof search["id"] === "string" ? { id: search["id"] } : {},
  head: () => ({
    meta: [{ title: ky.esim.my.seoTitle }, noindex()],
  }),
  component: MyEsimsPage,
});
