import { createFileRoute } from "@tanstack/react-router";
import { TicketsPage } from "@/components/pages/ExtraPages";
import { extraHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/tickets")({
  head: () => extraHead("ru", "tickets"),
  component: TicketsPage,
});
