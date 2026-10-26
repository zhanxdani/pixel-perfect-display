import { createFileRoute } from "@tanstack/react-router";
import { ProfilePage } from "@/components/account/pages/ProfilePage";
import en from "@/i18n/en";

export const Route = createFileRoute("/en/account/profile")({
  head: () => ({
    meta: [
      { title: `${en.cabinet.account.profile.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ProfilePage,
});
