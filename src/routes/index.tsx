import { createFileRoute } from "@tanstack/react-router";
import { HomePage } from "@/components/home/HomePage";
import { useMiniAppEntry } from "@/components/telegram/useMiniAppEntry";
import { heroPreloadLinks } from "@/components/home/hero/heroMedia";
import { loadHomePage } from "@/lib/livingHome";
import { organization, website } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/")({
  // The hero from the admin panel, rendered on the server with the page.
  loader: ({ context }) => loadHomePage("ru", context.queryClient),
  head: ({ loaderData }) => {
    const head = staticHead("ru", "home", "/", { nodes: [organization("ru"), website("ru")] });
    return { ...head, links: [...heroPreloadLinks(loaderData?.heroData, "ru"), ...head.links] };
  },
  component: Home,
});

function Home() {
  useMiniAppEntry();
  return <HomePage data={Route.useLoaderData()} />;
}
