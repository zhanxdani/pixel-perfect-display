import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/home/HomePage";
import { heroPreloadLink } from "@/components/home/HomeHero";
import { fetchHomeHero } from "@/lib/hero";
import ru from "@/i18n/ru";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/")({
  // The hero from the admin panel, rendered on the server with the page.
  loader: () => fetchHomeHero(),
  head: ({ loaderData }) => ({
    meta: seo({
      title: "Tourricon — туры по Кыргызстану от местных гидов",
      description: ru.home.subtitle,
      path: "/",
    }),
    links: [heroPreloadLink(loaderData), ...alternates("/", "ru")],
  }),
  component: Home,
});

function Home() {
  return <HomePage hero={Route.useLoaderData()} />;
}
