import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { RegisterPage, type SignupRole } from "@/components/auth/pages/RegisterPage";
import { safeRedirect } from "@/lib/auth";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/register")({
  validateSearch: (search: Record<string, unknown>): { role?: SignupRole; redirect?: string } => {
    const role = search["role"];
    const redirect = safeRedirect(search["redirect"]);
    return {
      ...(role === "organizer" || role === "tourist" ? { role } : {}),
      ...(redirect ? { redirect } : {}),
    };
  },
  head: () => ({
    meta: seo({
      title: "Регистрация — Tourricon",
      description: dictionary("ru").pages.register.description,
      path: "/register",
      robots: "noindex,follow",
    }),
  }),
  component: RegisterPage,
});
