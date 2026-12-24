import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { ResetPasswordPage } from "@/components/auth/pages/ResetPasswordPage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/reset-password")({
  head: () => ({
    meta: [
      { title: "Новый пароль — Tourricon" },
      { name: "description", content: dictionary("ru").auth.reset.subtitle },
      noindex(),
    ],
  }),
  component: ResetPasswordPage,
});
