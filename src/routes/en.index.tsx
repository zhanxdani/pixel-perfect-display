import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/home/HomePage";
import { heroPreloadLinks } from "@/components/home/hero/heroMedia";
import { loadHomePage } from "@/lib/livingHome";
import en from "@/i18n/en";
import { alternates, seo } from "@/lib/seo";

// The English home page: the same page as /, texts and the feed in English.
export const Route = createFileRoute("/en/")({
  // The hero from the admin panel, rendered on the server with the page.
  loader: () => loadHomePage("en"),
  head: ({ loaderData }) => ({
    meta: seo({
      title: "Tourricon — tours in Kyrgyzstan with local guides",
      description: en.home.subtitle,
      path: "/en",
      lang: "en",
    }),
    links: [...heroPreloadLinks(loaderData?.heroData, "en"), ...alternates("/", "en")],
  }),
  component: Home,
});

function Home() {
  return <HomePage data={Route.useLoaderData()} />;
}
