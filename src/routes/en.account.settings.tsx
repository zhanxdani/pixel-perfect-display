import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "@/components/account/pages/SettingsPage";
import en from "@/i18n/en";
import { noindex } from "@/lib/seo";

// «Настройки» of «Профиль» (docs/app-shell.md, «Настройки»).
export const Route = createFileRoute("/en/account/settings")({
  head: () => ({
    meta: [{ title: `${en.cabinet.account.settings.title} — Tourricon` }, noindex()],
  }),
  component: SettingsPage,
});
