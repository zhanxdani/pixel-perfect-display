import { createFileRoute } from "@tanstack/react-router";
import { AboutPage } from "@/components/pages/AboutPage";
import en from "@/i18n/en";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/en/about")({
  head: () => ({
    meta: seo({
      title: "About Tourricon",
      description: en.about.lead,
      path: "/en/about",
      lang: "en",
    }),
    links: alternates("/about", "en"),
  }),
  component: AboutPage,
});
