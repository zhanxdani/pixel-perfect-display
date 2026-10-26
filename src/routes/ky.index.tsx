import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/home/HomePage";
import { heroPreloadLinks } from "@/components/home/hero/heroMedia";
import { loadHomePage } from "@/lib/livingHome";
import ky from "@/i18n/ky";
import { alternates, seo } from "@/lib/seo";

// The Kyrgyz home page: the same page as /, texts and the feed in Kyrgyz.
export const Route = createFileRoute("/ky/")({
  // The hero from the admin panel, rendered on the server with the page.
  loader: () => loadHomePage("ky"),
  head: ({ loaderData }) => ({
    meta: seo({
      title: ky.brand.tagline,
      description: ky.home.subtitle,
      path: "/ky",
      lang: "ky",
    }),
    links: [...heroPreloadLinks(loaderData?.heroData, "ky"), ...alternates("/", "ky")],
  }),
  component: Home,
});

function Home() {
  return <HomePage data={Route.useLoaderData()} />;
}
