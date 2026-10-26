import { createFileRoute } from "@tanstack/react-router";
import { ResetPasswordPage } from "@/components/auth/pages/ResetPasswordPage";
import ky from "@/i18n/ky";

export const Route = createFileRoute("/ky/reset-password")({
  head: () => ({
    meta: [
      { title: "Жаңы сырсөз — Tourricon" },
      { name: "description", content: ky.auth.reset.subtitle },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ResetPasswordPage,
});
