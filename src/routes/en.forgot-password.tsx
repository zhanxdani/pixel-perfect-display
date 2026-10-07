import { createFileRoute } from "@tanstack/react-router";
import { ForgotPasswordPage } from "@/components/auth/pages/ForgotPasswordPage";
import en from "@/i18n/en";

export const Route = createFileRoute("/en/forgot-password")({
  head: () => ({
    meta: [
      { title: "Reset your password — Tourricon" },
      { name: "description", content: en.auth.forgot.subtitle },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ForgotPasswordPage,
});
