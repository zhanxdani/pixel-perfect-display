import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { ResetPasswordPage } from "@/components/auth/pages/ResetPasswordPage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/ky/reset-password")({
  head: () => ({
    meta: [
      { title: "Жаңы сырсөз — Tourricon" },
      { name: "description", content: dictionary("ky").auth.reset.subtitle },
      noindex(),
    ],
  }),
  component: ResetPasswordPage,
});
