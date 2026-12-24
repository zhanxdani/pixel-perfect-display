import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { ResetPasswordPage } from "@/components/auth/pages/ResetPasswordPage";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/en/reset-password")({
  head: () => ({
    meta: [
      { title: "New password — Tourricon" },
      { name: "description", content: dictionary("en").auth.reset.subtitle },
      noindex(),
    ],
  }),
  component: ResetPasswordPage,
});
