import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { ForgotPasswordPage } from "@/components/auth/pages/ForgotPasswordPage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/en/forgot-password")({
  head: () => ({
    meta: [
      { title: "Reset your password — Tourricon" },
      { name: "description", content: dictionary("en").auth.forgot.subtitle },
      noindex(),
    ],
  }),
  component: ForgotPasswordPage,
});
