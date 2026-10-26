import { createFileRoute } from "@tanstack/react-router";
import { ContestForm } from "@/components/admin/contests/ContestForm";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/admin/contests/new")({
  head: () => ({ meta: [noindex()] }),
  component: () => <ContestForm />,
});
