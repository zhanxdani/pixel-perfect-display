import { createFileRoute } from "@tanstack/react-router";
import { HotelsGate } from "@/components/hotels/HotelsGate";
import { HotelGuestPage } from "@/components/hotels/guest/HotelGuestPage";
import { parseHotelsSearch, type HotelsSearch } from "@/lib/hotels";
import { loadHotelPage } from "@/lib/hotelsRoutes";
import { hotelHead } from "@/lib/hotelsSeo";

// A property of «Отели» (docs/hotels-plan.md, О5), read on the server. Behind the
// flag `hotels`.
export const Route = createFileRoute("/ky/hotels/$slug")({
  validateSearch: (s: Record<string, unknown>): HotelsSearch => parseHotelsSearch(s),
  loaderDeps: ({ search }) => {
    const { in: from, out: to } = parseHotelsSearch(search);
    return from && to ? { in: from, out: to } : {};
  },
  loader: ({ params, deps, cause, context }) =>
    loadHotelPage("ky", params.slug, deps, { cause, context }),
  head: ({ loaderData, params }) => hotelHead("ky", params.slug, loaderData),
  component: Hotel,
  notFoundComponent: Hotel,
});

function Hotel() {
  const navigate = Route.useNavigate();
  const { slug } = Route.useParams();
  return (
    <HotelsGate>
      <HotelGuestPage
        key={slug}
        slug={slug}
        search={parseHotelsSearch(Route.useSearch())}
        initial={Route.useLoaderData()?.hotel}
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
