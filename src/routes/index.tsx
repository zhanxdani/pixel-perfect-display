import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/home/HomePage";
import { heroPreloadLinks } from "@/components/home/hero/heroMedia";
import { loadHomePage } from "@/lib/livingHome";
import ru from "@/i18n/ru";
import { alternates, seo } from "@/lib/seo";

export const Route = createFileRoute("/")({
  // The hero from the admin panel, rendered on the server with the page.
  loader: () => loadHomePage("ru"),
  head: ({ loaderData }) => ({
    meta: seo({
      title: "Tourricon — туры по Кыргызстану от местных гидов",
      description: ru.home.subtitle,
      path: "/",
    }),
    links: [...heroPreloadLinks(loaderData?.heroData, "ru"), ...alternates("/", "ru")],
  }),
  component: Home,
});

function Home() {
  return <HomePage data={Route.useLoaderData()} />;
}
