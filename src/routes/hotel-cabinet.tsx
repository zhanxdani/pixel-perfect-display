import { createFileRoute } from "@tanstack/react-router";
import { RequireRole } from "@/components/auth/RequireRole";
import { HotelCabinetPage } from "@/components/hotels/cabinet/HotelCabinetPage";
import { validateHotelCabinetSearch } from "@/components/hotels/cabinet/search";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

/*
 * «Отельный бизнес» (docs/hotels-plan.md, О3): the owner's cabinet.
 * ?tab= — «Заявки», «Календарь», «Отзывы», «Профиль»; ?status= — which
 * requests; ?hotel=new|<id>&step= — the form of a property; on the calendar
 * ?hotel=&unit= choose the place.
 */
export const Route = createFileRoute("/hotel-cabinet")({
  validateSearch: validateHotelCabinetSearch,
  head: () => ({ meta: [{ title: ru.hotelCabinet.seoTitle }, noindex()] }),
  component: HotelCabinet,
});

function HotelCabinet() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <RequireRole need="user">
      <HotelCabinetPage
        search={search}
        // A tab or a filter in place of another keeps the page where it is.
        go={(next, replace = false) =>
          void navigate({ search: next, replace, resetScroll: !replace })
        }
      />
    </RequireRole>
  );
}
