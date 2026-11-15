import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "@/components/account/pages/SettingsPage";
import ky from "@/i18n/ky";
import { noindex } from "@/lib/seo";

// «Настройки» of «Профиль» (docs/app-shell.md, «Настройки»).
export const Route = createFileRoute("/ky/account/settings")({
  head: () => ({
    meta: [{ title: `${ky.cabinet.account.settings.title} — Tourricon` }, noindex()],
  }),
  component: SettingsPage,
});
