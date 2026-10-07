import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/home/HomePage";
import { heroPreloadLink } from "@/components/home/HomeHero";
import ru from "@/i18n/ru";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: seo({
      title: "Tourricon — туры по Кыргызстану от местных гидов",
      description: ru.home.subtitle,
      path: "/",
    }),
    links: [heroPreloadLink(), ...alternates("/", "ru")],
  }),
  component: HomePage,
});
