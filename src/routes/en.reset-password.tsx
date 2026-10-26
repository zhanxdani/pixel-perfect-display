import { createFileRoute } from "@tanstack/react-router";
import { ResetPasswordPage } from "@/components/auth/pages/ResetPasswordPage";
import en from "@/i18n/en";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/en/reset-password")({
  head: () => ({
    meta: [
      { title: "New password — Tourricon" },
      { name: "description", content: en.auth.reset.subtitle },
      noindex(),
    ],
  }),
  component: ResetPasswordPage,
});
