import { createFileRoute } from "@tanstack/react-router";
import { ProfilePage } from "@/components/account/pages/ProfilePage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/account/profile")({
  head: () => ({
    meta: [{ title: `${ru.cabinet.account.profile.title} — Tourricon` }, noindex()],
  }),
  component: ProfilePage,
});
