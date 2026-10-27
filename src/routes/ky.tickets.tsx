import { createFileRoute } from "@tanstack/react-router";
import { TicketsPage } from "@/components/pages/ExtraPages";
import { extraHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/ky/tickets")({
  head: () => extraHead("ky", "tickets"),
  component: TicketsPage,
});
