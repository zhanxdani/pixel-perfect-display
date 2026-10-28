import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/home/HomePage";
import { heroPreloadLinks } from "@/components/home/hero/heroMedia";
import { loadHomePage } from "@/lib/livingHome";
import { organization, website } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";

// The English home page: the same page as /, texts and the feed in English.
export const Route = createFileRoute("/en/")({
  // The hero from the admin panel, rendered on the server with the page.
  loader: ({ context }) => loadHomePage("en", context.queryClient),
  head: ({ loaderData }) => {
    const head = staticHead("en", "home", "/", { nodes: [organization("en"), website("en")] });
    return { ...head, links: [...heroPreloadLinks(loaderData?.heroData, "en"), ...head.links] };
  },
  component: Home,
});

function Home() {
  return <HomePage data={Route.useLoaderData()} />;
}
