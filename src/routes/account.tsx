import { createFileRoute } from "@tanstack/react-router";
import { AccountLayout } from "@/components/account/pages/AccountLayout";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/account")({
  head: () => ({
    meta: [
      { title: `${ru.cabinet.account.title} — Tourricon` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: AccountLayout,
});
