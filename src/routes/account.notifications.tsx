import { createFileRoute } from "@tanstack/react-router";
import { NotificationsPage } from "@/components/social/Notifications";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

// The bell's list as a page (phones; docs/social.md).
export const Route = createFileRoute("/account/notifications")({
  head: () => ({
    meta: [{ title: `${ru.social.notifications.title} — Tourricon` }, noindex()],
  }),
  component: NotificationsPage,
});
