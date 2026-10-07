import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/home/HomePage";
import { heroPreloadLink } from "@/components/home/HomeHero";
import en from "@/i18n/en";
import { alternates, seo } from "@/lib/seo";

// The English home page: the same page as /, texts and the feed in English.
export const Route = createFileRoute("/en/")({
  head: () => ({
    meta: seo({
      title: "Tourricon — tours in Kyrgyzstan with local guides",
      description: en.home.subtitle,
      path: "/en",
      lang: "en",
    }),
    links: [heroPreloadLink(), ...alternates("/", "en")],
  }),
  component: HomePage,
});
