import { createFileRoute } from "@tanstack/react-router";
import { SettingsPage } from "@/components/account/pages/SettingsPage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

// «Настройки» of «Профиль» (docs/app-shell.md, «Настройки»).
export const Route = createFileRoute("/account/settings")({
  head: () => ({
    meta: [{ title: `${ru.cabinet.account.settings.title} — Tourricon` }, noindex()],
  }),
  component: SettingsPage,
});
