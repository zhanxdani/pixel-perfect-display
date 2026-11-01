import { createFileRoute } from "@tanstack/react-router";
import { LoginPage } from "@/components/auth/pages/LoginPage";
import en from "@/i18n/en";
import { safeRedirect } from "@/lib/auth";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/en/login")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string; telegram?: boolean } => {
    const redirect = safeRedirect(search["redirect"]);
    // ?telegram=1 (the bot's «Войти на сайт» link): the Telegram sign-in starts at once.
    const telegram = search["telegram"] === "1" || search["telegram"] === true;
    return { ...(redirect ? { redirect } : {}), ...(telegram ? { telegram: true } : {}) };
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
