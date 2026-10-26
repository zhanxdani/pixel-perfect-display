import { createFileRoute } from "@tanstack/react-router";
import { LoginPage } from "@/components/auth/pages/LoginPage";
import en from "@/i18n/en";
import { safeRedirect } from "@/lib/auth";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/en/login")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => {
    const redirect = safeRedirect(search["redirect"]);
    return redirect ? { redirect } : {};
  },
  head: () => ({
    meta: seo({
      title: "Sign in — Tourricon",
      description: en.pages.login.description,
      path: "/en/login",
      robots: "noindex,follow",
      lang: "en",
    }),
  }),
  component: LoginPage,
});
