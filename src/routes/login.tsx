import { createFileRoute } from "@tanstack/react-router";
import { LoginPage } from "@/components/auth/pages/LoginPage";
import ru from "@/i18n/ru";
import { safeRedirect } from "@/lib/auth";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string; telegram?: boolean } => {
    const redirect = safeRedirect(search["redirect"]);
    // ?telegram=1 (the bot's «Войти на сайт» link): the Telegram sign-in starts at once.
    const telegram = search["telegram"] === "1" || search["telegram"] === true;
    return { ...(redirect ? { redirect } : {}), ...(telegram ? { telegram: true } : {}) };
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
