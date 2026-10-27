import { createFileRoute } from "@tanstack/react-router";
import { TicketsPage } from "@/components/pages/ExtraPages";
import { extraHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/en/tickets")({
  head: () => extraHead("en", "tickets"),
  component: TicketsPage,
});
