import { createFileRoute } from "@tanstack/react-router";
import { NomadHomesPage } from "@/components/homes/NomadHomesPage";
import { nomadHomesHead } from "@/lib/homesSeo";
import { loadNomadHomes, parseHomesSearch, type HomesSearch } from "@/lib/nomadHomes";

// «Дом кочевника» (docs/nomad-homes.md, «Гостям»), drawn with its cards on the
// server. The filters (region, guests, price, kind) are in the address.
export const Route = createFileRoute("/en/nomad-homes/")({
  validateSearch: (s: Record<string, unknown>): HomesSearch => parseHomesSearch(s),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps, context }) =>
    loadNomadHomes(context.queryClient, "en", deps).catch(() => ({ page: null, regions: [] })),
  head: ({ loaderData, match }) => nomadHomesHead("en", match.search, loaderData),
  component: Homes,
});

function Homes() {
  const navigate = Route.useNavigate();
  return (
    <NomadHomesPage
      search={Route.useSearch()}
      initial={Route.useLoaderData()}
      // Empty values are dropped, so the address stays clean.
      onSearch={(patch) =>
        void navigate({
          search: (prev) => parseHomesSearch({ ...prev, ...patch }),
          replace: true,
          resetScroll: false,
        })
      }
    />
  );
}
