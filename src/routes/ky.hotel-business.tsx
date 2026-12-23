import { createFileRoute } from "@tanstack/react-router";
import { HotelBusinessPage } from "@/components/hotels/HotelBusinessPage";
import { HotelsGate } from "@/components/hotels/HotelsGate";
import { hotelBusinessHead } from "@/lib/pageSeo";
import { loadSiteFlags } from "@/lib/siteFlags";

// «Отельный бизнес» in Kyrgyz (docs/hotels-plan.md, О3): the application of an owner
// of a hotel, yurts or a campsite. Behind the flag `hotels`.
export const Route = createFileRoute("/ky/hotel-business")({
  loader: ({ context }) => loadSiteFlags(context.queryClient),
  head: ({ loaderData }) => hotelBusinessHead("ky", loaderData),
  component: HotelBusiness,
});

function HotelBusiness() {
  return (
    <HotelsGate>
      <HotelBusinessPage />
    </HotelsGate>
  );
}
