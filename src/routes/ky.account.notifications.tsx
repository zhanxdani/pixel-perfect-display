import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { NotificationsPage } from "@/components/social/Notifications";
import { noindex } from "@/lib/seo";

// The bell's list as a page (phones; docs/social.md).
export const Route = createFileRoute("/ky/account/notifications")({
  head: () => ({
    meta: [{ title: `${dictionary("ky").social.notifications.title} — Tourricon` }, noindex()],
  }),
  component: NotificationsPage,
});
