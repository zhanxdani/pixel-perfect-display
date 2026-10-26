import { createFileRoute } from "@tanstack/react-router";
import { AccountHome } from "@/components/account/pages/AccountHome";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/ky/account/")({
  head: () => ({ meta: [noindex()] }),
  component: AccountHome,
});
