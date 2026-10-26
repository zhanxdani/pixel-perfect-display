import { createFileRoute } from "@tanstack/react-router";
import { AccountLayout } from "@/components/account/pages/AccountLayout";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/account")({
  head: () => ({
    meta: [{ title: `${ru.cabinet.account.title} — Tourricon` }, noindex()],
  }),
  component: AccountLayout,
});
