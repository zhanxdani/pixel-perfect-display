import { createFileRoute, notFound } from "@tanstack/react-router";
import { NomadHomePage, NomadHomeSkeleton } from "@/components/homes/NomadHomePage";
import { NotFoundPage } from "@/components/NotFoundPage";
import { nomadHomeHead } from "@/lib/homesSeo";
import { fetchNomadHome, useNomadHome } from "@/lib/nomadHomes";

// A home's page of «Дом кочевника» (docs/nomad-homes.md): read on the server
// for search engines and link previews. A home not on the site: 404 (its host
// and the staff still see it in the browser).
export const Route = createFileRoute("/ky/nomad-homes/$slug")({
  loader: async ({ params }) => {
    const home = await fetchNomadHome("ky", params.slug).catch(() => undefined);
    if (home === null) throw notFound();
    return { home };
  },
  head: ({ loaderData, params }) => nomadHomeHead("ky", params.slug, loaderData),
  component: Home,
  notFoundComponent: HomeNotFound,
});

function Home() {
  const { slug } = Route.useParams();
  return <NomadHomePage slug={slug} initial={Route.useLoaderData().home} />;
}

function HomeNotFound() {
  const { slug } = Route.useParams();
  const home = useNomadHome("ky", slug);
  if (home.isPending) return <NomadHomeSkeleton />;
  return home.data ? (
    <NomadHomePage slug={slug} initial={home.data} />
  ) : (
    <NotFoundPage kind="home" />
  );
}
