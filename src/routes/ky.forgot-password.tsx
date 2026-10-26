import { createFileRoute } from "@tanstack/react-router";
import { ForgotPasswordPage } from "@/components/auth/pages/ForgotPasswordPage";
import ky from "@/i18n/ky";

export const Route = createFileRoute("/ky/forgot-password")({
  head: () => ({
    meta: [
      { title: "Сырсөздү калыбына келтирүү — Tourricon" },
      { name: "description", content: ky.auth.forgot.subtitle },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: ForgotPasswordPage,
});
