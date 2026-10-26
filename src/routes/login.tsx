import { createFileRoute } from "@tanstack/react-router";
import { LoginPage } from "@/components/auth/pages/LoginPage";
import ru from "@/i18n/ru";
import { safeRedirect } from "@/lib/auth";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } => {
    const redirect = safeRedirect(search["redirect"]);
    return redirect ? { redirect } : {};
  },
  head: () => ({
    meta: seo({
      title: "Войти — Tourricon",
      description: ru.pages.login.description,
      path: "/login",
      robots: "noindex,follow",
    }),
  }),
  component: LoginPage,
});
