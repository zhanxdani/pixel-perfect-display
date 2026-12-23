import { createFileRoute } from "@tanstack/react-router";
import { HotelsGate } from "@/components/hotels/HotelsGate";
import { HotelsPage } from "@/components/hotels/guest/HotelsPage";
import { fetchHotels, parseHotelsSearch, type HotelsSearch } from "@/lib/hotels";
import { hotelsHead } from "@/lib/hotelsSeo";
import { fetchRegions } from "@/lib/organizer";
import { loadSiteFlags } from "@/lib/siteFlags";

// «Отели» (docs/hotels-plan.md, О5): the list, drawn with its cards on the
// server. The dates, the guests and the filters are in the address. Behind the
// flag `hotels`.
export const Route = createFileRoute("/en/hotels/")({
  validateSearch: (s: Record<string, unknown>): HotelsSearch => parseHotelsSearch(s),
  loaderDeps: ({ search }) => search,
  loader: async ({ deps, context }) => {
    const [list, regions, flags] = await Promise.all([
      fetchHotels("en", deps).catch(() => null),
      fetchRegions().catch(() => null),
      loadSiteFlags(context.queryClient),
    ]);
    // Closed for a visitor the server does not know: the team reads it in the browser.
    return { list: list?.open ? list : null, regions, flags };
  },
  head: ({ loaderData, match }) => hotelsHead("en", match.search, loaderData),
  component: Hotels,
});

function Hotels() {
  const navigate = Route.useNavigate();
  return (
    <HotelsGate>
      <HotelsPage
        search={Route.useSearch()}
        initial={Route.useLoaderData()}
        onSearch={(patch) =>
          void navigate({
            search: (prev) => parseHotelsSearch({ ...prev, ...patch }),
            replace: true,
            resetScroll: false,
          })
        }
      />
    </HotelsGate>
  );
}
