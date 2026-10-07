import { createFileRoute } from "@tanstack/react-router";
import { ForgotPasswordPage } from "@/components/auth/pages/ForgotPasswordPage";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [
      { title: "Восстановление пароля — Tourricon" },
      { name: "description", content: ru.auth.forgot.subtitle },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ForgotPasswordPage,
});
