import { createFileRoute } from "@tanstack/react-router";
import { ResetPasswordPage } from "@/components/auth/pages/ResetPasswordPage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Новый пароль — Tourricon" },
      { name: "description", content: ru.auth.reset.subtitle },
      noindex(),
    ],
  }),
  component: ResetPasswordPage,
});
