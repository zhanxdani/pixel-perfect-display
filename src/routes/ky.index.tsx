import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/home/HomePage";
import { heroPreloadLinks } from "@/components/home/hero/heroMedia";
import { loadHomePage } from "@/lib/livingHome";
import { organization, website } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";

// The Kyrgyz home page: the same page as /, texts and the feed in Kyrgyz.
export const Route = createFileRoute("/ky/")({
  // The hero from the admin panel, rendered on the server with the page.
  loader: ({ context }) => loadHomePage("ky", context.queryClient),
  head: ({ loaderData }) => {
    const head = staticHead("ky", "home", "/", { nodes: [organization("ky"), website("ky")] });
    return { ...head, links: [...heroPreloadLinks(loaderData?.heroData, "ky"), ...head.links] };
  },
  component: Home,
});

function Home() {
  return <HomePage data={Route.useLoaderData()} />;
}
