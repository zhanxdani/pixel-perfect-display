import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";
import ru from "@/i18n/ru";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: seo({
      title: "Пользовательское соглашение — Tourricon",
      description: ru.pages.terms.description,
      path: "/terms",
    }),
    links: alternates("/terms", "ru"),
  }),
  component: () => <LegalPage doc="terms" />,
});
