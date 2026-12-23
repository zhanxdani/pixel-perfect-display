import { createFileRoute } from "@tanstack/react-router";
import { HotelsGate } from "@/components/hotels/HotelsGate";
import { HotelsPage } from "@/components/hotels/guest/HotelsPage";
import { parseHotelsSearch, type HotelsSearch } from "@/lib/hotels";
import { loadHotelsPage } from "@/lib/hotelsRoutes";
import { hotelsHead } from "@/lib/hotelsSeo";

// «Отели» (docs/hotels-plan.md, О5): the list, drawn with its cards on the
// server. The dates, the guests and the filters are in the address. Behind the
// flag `hotels`.
export const Route = createFileRoute("/en/hotels/")({
  validateSearch: (s: Record<string, unknown>): HotelsSearch => parseHotelsSearch(s),
  loaderDeps: ({ search }) => parseHotelsSearch(search),
  loader: ({ deps, cause, context }) => loadHotelsPage("en", deps, { cause, context }),
  head: ({ loaderData, match }) => hotelsHead("en", parseHotelsSearch(match.search), loaderData),
  component: Hotels,
});

function Hotels() {
  const navigate = Route.useNavigate();
  return (
    <HotelsGate>
      <HotelsPage
        search={parseHotelsSearch(Route.useSearch())}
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
