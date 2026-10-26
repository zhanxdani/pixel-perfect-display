import { createFileRoute } from "@tanstack/react-router";
import { LegalPage } from "@/components/LegalPage";
import ky from "@/i18n/ky";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/ky/privacy")({
  head: () => ({
    meta: seo({
      title: "Купуялык саясаты — Tourricon",
      description: ky.pages.privacy.description,
      path: "/ky/privacy",
      lang: "ky",
    }),
    links: alternates("/privacy", "ky"),
  }),
  component: () => <LegalPage doc="privacy" />,
});
