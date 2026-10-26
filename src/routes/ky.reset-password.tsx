import { createFileRoute } from "@tanstack/react-router";
import { ResetPasswordPage } from "@/components/auth/pages/ResetPasswordPage";
import ky from "@/i18n/ky";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/ky/reset-password")({
  head: () => ({
    meta: [
      { title: "Жаңы сырсөз — Tourricon" },
      { name: "description", content: ky.auth.reset.subtitle },
      noindex(),
    ],
  }),
  component: ResetPasswordPage,
});
