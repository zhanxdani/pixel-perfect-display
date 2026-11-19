import { createFileRoute } from "@tanstack/react-router";
import { RequireRole } from "@/components/auth/RequireRole";
import {
  SHOP_CABINET_TABS,
  ShopCabinetPage,
  type ShopCabinetStatus,
  type ShopCabinetTab,
} from "@/components/shop/ShopCabinetPage";
import ru from "@/i18n/ru";
import { noindex } from "@/lib/seo";

/*
 * «Мой магазин» (docs/shop.md, «Режим магазина»): the cabinet of a shop.
 * ?tab= — «Заявки», «Профиль», «Статистика»; ?status= — which requests.
 */

const STATUSES = ["accepted", "done", "rejected", "cancelled", "all"] as const;
type Search = {
  tab?: Exclude<ShopCabinetTab, "items">;
  status?: Exclude<ShopCabinetStatus, "new">;
};

export const Route = createFileRoute("/shop-cabinet")({
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(SHOP_CABINET_TABS.includes(s["tab"] as ShopCabinetTab) && s["tab"] !== "items"
      ? { tab: s["tab"] as Exclude<ShopCabinetTab, "items"> }
      : {}),
    ...(STATUSES.includes(s["status"] as (typeof STATUSES)[number])
      ? { status: s["status"] as Exclude<ShopCabinetStatus, "new"> }
      : {}),
  }),
  head: () => ({ meta: [{ title: ru.shopCabinet.seoTitle }, noindex()] }),
  component: ShopCabinet,
});

function ShopCabinet() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  return (
    <RequireRole need="user">
      <ShopCabinetPage
        tab={search.tab ?? "items"}
        status={search.status ?? "new"}
        onTab={(tab) => void navigate({ search: tab === "items" ? {} : { tab }, replace: true })}
        onStatus={(status) =>
          void navigate({
            search: status === "new" ? { tab: "requests" } : { tab: "requests", status },
            replace: true,
          })
        }
      />
    </RequireRole>
  );
}
