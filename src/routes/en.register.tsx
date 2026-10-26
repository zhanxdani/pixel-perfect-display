import { createFileRoute } from "@tanstack/react-router";
import { RegisterPage, type SignupRole } from "@/components/auth/pages/RegisterPage";
import en from "@/i18n/en";
import { safeRedirect } from "@/lib/auth";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/en/register")({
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
      title: "Sign up — Tourricon",
      description: en.pages.register.description,
      path: "/en/register",
      robots: "noindex,follow",
      lang: "en",
    }),
  }),
  component: RegisterPage,
});
