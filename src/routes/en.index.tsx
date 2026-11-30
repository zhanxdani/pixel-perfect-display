import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/home/HomePage";
import { heroPreloadLinks } from "@/components/home/hero/heroMedia";
import { loadHomePage } from "@/lib/livingHome";
import { organization, website } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";
import { loadSharePreview, shareHeadOptions } from "@/lib/sharePreview";

// The English home page: the same page as /, texts and the feed in English.
export const Route = createFileRoute("/en/")({
  // The hero from the admin panel, rendered on the server with the page.
  // …and the link preview set there (docs/share-preview.md).
  loader: async ({ context }) => {
    const [home, share] = await Promise.all([
      loadHomePage("en", context.queryClient),
      loadSharePreview(),
    ]);
    return { ...home, share };
  },
  head: ({ loaderData }) => {
    const head = staticHead("en", "home", "/", {
      nodes: [organization("en"), website("en")],
      ...shareHeadOptions(loaderData?.share, "en"),
    });
    return { ...head, links: [...heroPreloadLinks(loaderData?.heroData, "en"), ...head.links] };
  },
  component: Home,
});

function Home() {
  return <HomePage data={Route.useLoaderData()} />;
}
