import { createFileRoute } from "@tanstack/react-router";
import { AboutPage } from "@/components/pages/AboutPage";
import { loadAboutPage } from "@/lib/about";
import { aboutNodes } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/about")({
  // The page's content from the admin panel, rendered on the server (docs/about.md).
  loader: ({ context }) => loadAboutPage("ru", context.queryClient),
  head: ({ loaderData }) =>
    staticHead("ru", "about", "/about", { nodes: aboutNodes("ru", loaderData) }),
  component: About,
});

function About() {
  return <AboutPage lang="ru" initial={Route.useLoaderData()} />;
}
