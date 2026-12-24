import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { ForgotPasswordPage } from "@/components/auth/pages/ForgotPasswordPage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/ky/forgot-password")({
  head: () => ({
    meta: [
      { title: "Сырсөздү калыбына келтирүү — Tourricon" },
      { name: "description", content: dictionary("ky").auth.forgot.subtitle },
      noindex(),
    ],
  }),
  component: ForgotPasswordPage,
});
