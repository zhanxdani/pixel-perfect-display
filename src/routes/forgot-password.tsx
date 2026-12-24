import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { ForgotPasswordPage } from "@/components/auth/pages/ForgotPasswordPage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/forgot-password")({
  head: () => ({
    meta: [
      { title: "Восстановление пароля — Tourricon" },
      { name: "description", content: dictionary("ru").auth.forgot.subtitle },
      noindex(),
    ],
  }),
  component: ForgotPasswordPage,
});
