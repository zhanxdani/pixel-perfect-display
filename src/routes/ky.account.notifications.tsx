import { createFileRoute } from "@tanstack/react-router";
import { NotificationsPage } from "@/components/social/Notifications";
import ky from "@/i18n/ky";
import { noindex } from "@/lib/seo";

// The bell's list as a page (phones; docs/social.md).
export const Route = createFileRoute("/ky/account/notifications")({
  head: () => ({
    meta: [{ title: `${ky.social.notifications.title} — Tourricon` }, noindex()],
  }),
  component: NotificationsPage,
});
