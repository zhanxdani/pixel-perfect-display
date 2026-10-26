import { createFileRoute } from "@tanstack/react-router";
import { AboutPage } from "@/components/pages/AboutPage";
import ky from "@/i18n/ky";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/ky/about")({
  head: () => ({
    meta: seo({
      title: "Tourricon жөнүндө",
      description: ky.about.lead,
      path: "/ky/about",
      lang: "ky",
    }),
    links: alternates("/about", "ky"),
  }),
  component: AboutPage,
});
