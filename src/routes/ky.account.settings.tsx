import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { SettingsPage } from "@/components/account/pages/SettingsPage";
import { noindex } from "@/lib/seo";

// «Настройки» of «Профиль» (docs/app-shell.md, «Настройки»).
export const Route = createFileRoute("/ky/account/settings")({
  head: () => ({
    meta: [{ title: `${dictionary("ky").cabinet.account.settings.title} — Tourricon` }, noindex()],
  }),
  component: SettingsPage,
});
