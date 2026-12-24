import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { RegisterPage, type SignupRole } from "@/components/auth/pages/RegisterPage";
import { safeRedirect } from "@/lib/auth";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/ky/register")({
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
      title: "Катталуу — Tourricon",
      description: dictionary("ky").pages.register.description,
      path: "/ky/register",
      robots: "noindex,follow",
      lang: "ky",
    }),
  }),
  component: RegisterPage,
});
