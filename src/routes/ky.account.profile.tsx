import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { ProfilePage } from "@/components/account/pages/ProfilePage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/ky/account/profile")({
  head: () => ({
    meta: [{ title: `${dictionary("ky").cabinet.account.profile.title} — Tourricon` }, noindex()],
  }),
  component: ProfilePage,
});
