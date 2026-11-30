import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/home/HomePage";
import { heroPreloadLinks } from "@/components/home/hero/heroMedia";
import { loadHomePage } from "@/lib/livingHome";
import { organization, website } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";
import { loadSharePreview, shareHeadOptions } from "@/lib/sharePreview";

// The Kyrgyz home page: the same page as /, texts and the feed in Kyrgyz.
export const Route = createFileRoute("/ky/")({
  // The hero from the admin panel, rendered on the server with the page.
  // …and the link preview set there (docs/share-preview.md).
  loader: async ({ context }) => {
    const [home, share] = await Promise.all([
      loadHomePage("ky", context.queryClient),
      loadSharePreview(),
    ]);
    return { ...home, share };
  },
  head: ({ loaderData }) => {
    const head = staticHead("ky", "home", "/", {
      nodes: [organization("ky"), website("ky")],
      ...shareHeadOptions(loaderData?.share, "ky"),
    });
    return { ...head, links: [...heroPreloadLinks(loaderData?.heroData, "ky"), ...head.links] };
  },
  component: Home,
});

function Home() {
  return <HomePage data={Route.useLoaderData()} />;
}
