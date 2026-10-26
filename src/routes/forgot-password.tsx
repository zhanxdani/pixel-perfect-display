import { createFileRoute } from "@tanstack/react-router";
import { ForgotPasswordPage } from "@/components/auth/pages/ForgotPasswordPage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [
      { title: "Восстановление пароля — Tourricon" },
      { name: "description", content: ru.auth.forgot.subtitle },
      noindex(),
    ],
  }),
  component: ForgotPasswordPage,
});
