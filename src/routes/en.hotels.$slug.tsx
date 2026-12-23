import { createFileRoute, notFound } from "@tanstack/react-router";
import { HotelsGate } from "@/components/hotels/HotelsGate";
import { HotelGuestPage } from "@/components/hotels/guest/HotelGuestPage";
import { fetchHotel, parseHotelsSearch, type HotelsSearch } from "@/lib/hotels";
import { hotelHead } from "@/lib/hotelsSeo";
import { hotelsListed } from "@/lib/pageSeo";
import { loadSiteFlags } from "@/lib/siteFlags";

// A property of «Отели» (docs/hotels-plan.md, О5), read on the server. With the
// section open an unknown one is a 404; its owner and the team still see it,
// read again in the browser. Behind the flag `hotels`.
export const Route = createFileRoute("/en/hotels/$slug")({
  validateSearch: (s: Record<string, unknown>): HotelsSearch => parseHotelsSearch(s),
  loaderDeps: ({ search }) => ({ in: search.in, out: search.out }),
  loader: async ({ params, deps, context }) => {
    const dates = deps.in && deps.out ? { in: deps.in, out: deps.out } : {};
    const [hotel, flags] = await Promise.all([
      fetchHotel(params.slug, "en", dates).catch(() => undefined),
      loadSiteFlags(context.queryClient),
    ]);
    if (hotel === null && hotelsListed(flags, "en")) throw notFound();
    return { hotel, flags };
  },
  head: ({ loaderData, params }) => hotelHead("en", params.slug, loaderData),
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
        search={Route.useSearch()}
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
