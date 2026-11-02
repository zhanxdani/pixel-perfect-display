import { createFileRoute } from "@tanstack/react-router";
import { AboutPage } from "@/components/pages/AboutPage";
import { loadAboutPage } from "@/lib/about";
import { aboutNodes } from "@/lib/jsonld";
import { staticHead } from "@/lib/pageSeo";

export const Route = createFileRoute("/ky/about")({
  loader: ({ context }) => loadAboutPage("ky", context.queryClient),
  head: ({ loaderData }) =>
    staticHead("ky", "about", "/about", { nodes: aboutNodes("ky", loaderData) }),
  component: About,
});

function About() {
  return <AboutPage lang="ky" initial={Route.useLoaderData()} />;
}
