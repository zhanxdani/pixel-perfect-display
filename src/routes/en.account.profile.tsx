import { createFileRoute } from "@tanstack/react-router";
import { ProfilePage } from "@/components/account/pages/ProfilePage";
import en from "@/i18n/en";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/en/account/profile")({
  head: () => ({
    meta: [{ title: `${en.cabinet.account.profile.title} — Tourricon` }, noindex()],
  }),
  component: ProfilePage,
});
