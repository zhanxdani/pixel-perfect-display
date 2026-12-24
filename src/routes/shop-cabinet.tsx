import { createFileRoute } from "@tanstack/react-router";
import { RequireRole } from "@/components/auth/RequireRole";
import { ShopCabinetPage } from "@/components/shop/ShopCabinetPage";
import { validateShopCabinetSearch } from "@/components/shop/cabinetSearch";
import { staffHead } from "@/lib/seo";

/*
 * «Мой магазин» (docs/shop.md, «Режим магазина»): the cabinet of a shop.
 * ?tab= — «Заявки», «Профиль», «Статистика»; ?status= — which requests.
 */

export const Route = createFileRoute("/shop-cabinet")({
  validateSearch: validateShopCabinetSearch,
  head: staffHead((s) => s.shopCabinet.seoTitle),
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
