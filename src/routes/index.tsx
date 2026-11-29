import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/home/HomePage";
import { useMiniAppEntry } from "@/components/telegram/useMiniAppEntry";
import { heroPreloadLinks } from "@/components/home/hero/heroMedia";
import { loadHomePage } from "@/lib/livingHome";
import { organization, website } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";
import { loadSharePreview, shareHeadOptions } from "@/lib/sharePreview";

export const Route = createFileRoute("/")({
  // The hero from the admin panel, rendered on the server with the page.
  // …and the link preview set there (docs/share-preview.md).
  loader: async ({ context }) => {
    const [home, share] = await Promise.all([
      loadHomePage("ru", context.queryClient),
      loadSharePreview(),
    ]);
    return { ...home, share };
  },
  head: ({ loaderData }) => {
    const head = staticHead("ru", "home", "/", {
      nodes: [organization("ru"), website("ru")],
      ...shareHeadOptions(loaderData?.share, "ru"),
    });
    return { ...head, links: [...heroPreloadLinks(loaderData?.heroData, "ru"), ...head.links] };
  },
  component: Home,
});

function Home() {
  useMiniAppEntry();
  return <HomePage data={Route.useLoaderData()} />;
}
