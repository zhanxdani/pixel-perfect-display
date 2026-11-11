import { createFileRoute } from "@tanstack/react-router";
import { NotificationsPage } from "@/components/social/Notifications";
import en from "@/i18n/en";
import { noindex } from "@/lib/seo";

// The bell's list as a page (phones; docs/social.md).
export const Route = createFileRoute("/en/account/notifications")({
  head: () => ({
    meta: [{ title: `${en.social.notifications.title} — Tourricon` }, noindex()],
  }),
  component: NotificationsPage,
});
