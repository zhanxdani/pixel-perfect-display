import { createFileRoute } from "@tanstack/react-router";
import { ContestForm } from "@/components/admin/contests/ContestForm";

export const Route = createFileRoute("/admin/contests/new")({
  component: () => <ContestForm />,
});
