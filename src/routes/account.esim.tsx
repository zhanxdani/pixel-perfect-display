import { createFileRoute } from "@tanstack/react-router";
import { MyEsimsPage } from "@/components/account/pages/MyEsimsPage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/account/esim")({
  validateSearch: (search: Record<string, unknown>): { id?: string } =>
    typeof search["id"] === "string" ? { id: search["id"] } : {},
  head: () => ({
    meta: [{ title: ru.esim.my.seoTitle }, noindex()],
  }),
  component: MyEsimsPage,
});
