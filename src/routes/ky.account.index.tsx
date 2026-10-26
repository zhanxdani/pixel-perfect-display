import { createFileRoute } from "@tanstack/react-router";
import { AccountHome } from "@/components/account/pages/AccountHome";

export const Route = createFileRoute("/ky/account/")({
  component: AccountHome,
});
