import { createFileRoute } from "@tanstack/react-router";
import { AccountHome } from "@/components/account/pages/AccountHome";

export const Route = createFileRoute("/en/account/")({
  component: AccountHome,
});
