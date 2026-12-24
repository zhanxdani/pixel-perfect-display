import { createFileRoute } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { LegalPage } from "@/components/LegalPage";
import terms from "@/i18n/legal/terms.ru";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/terms")({
  head: () => ({
    meta: seo({
      title: "Пользовательское соглашение — Tourricon",
      description: dictionary("ru").pages.terms.description,
      path: "/terms",
    }),
    links: alternates("/terms", "ru"),
  }),
  component: () => <LegalPage doc="terms" sections={terms} />,
});
