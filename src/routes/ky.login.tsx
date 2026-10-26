import { createFileRoute } from "@tanstack/react-router";
import { LoginPage } from "@/components/auth/pages/LoginPage";
import ky from "@/i18n/ky";
import { safeRedirect } from "@/lib/auth";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/ky/login")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => {
    const redirect = safeRedirect(search["redirect"]);
    return redirect ? { redirect } : {};
  },
  head: () => ({
    meta: seo({
      title: "Кирүү — Tourricon",
      description: ky.pages.login.description,
      path: "/ky/login",
      robots: "noindex,follow",
      lang: "ky",
    }),
  }),
  component: LoginPage,
});
