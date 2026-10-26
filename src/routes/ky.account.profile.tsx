import { createFileRoute } from "@tanstack/react-router";
import { ProfilePage } from "@/components/account/pages/ProfilePage";
import ky from "@/i18n/ky";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/ky/account/profile")({
  head: () => ({
    meta: [{ title: `${ky.cabinet.account.profile.title} — Tourricon` }, noindex()],
  }),
  component: ProfilePage,
});
