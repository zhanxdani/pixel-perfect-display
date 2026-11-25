import { Link } from "@tanstack/react-router";
import { ApproxPrice } from "@/components/ApproxPrice";
import { shopIcon } from "@/components/shop/shopIcons";
import { ShopRating } from "@/components/shop/ShopReviews";
import { routeTo, useLang, useT } from "@/i18n";
import {
  isSampleShop,
  shopPriceLabel,
  shopPriceSom,
  type ShopCard,
  type ShopMode,
} from "@/lib/shop";
import { cn } from "@/lib/utils";

/**
 * «Прокат» and «Продажа» marks: what the shop does with the item. `sample`
 * adds «Пример»: a thing of a sample shop (isSampleShop).
 */
export function ShopBadges({
  item,
  sample = false,
  className,
}: {
  item: { rent_price_day: number | null; sale_price: number | null };
  sample?: boolean;
  className?: string;
}) {
  const t = useT().shop.badge;
  const sampleLabel = useT().shop.sample.badge;
  const badge =
    "inline-flex h-6 items-center rounded-full px-2.5 text-[12px] font-semibold leading-none";
  return (
    <span className={cn("flex flex-wrap gap-1.5", className)}>
      {item.rent_price_day != null ? (
        <span className={cn(badge, "bg-primary text-primary-foreground")}>{t.rent}</span>
      ) : null}
      {item.sale_price != null ? (
        <span className={cn(badge, "bg-card text-foreground shadow-[var(--shadow-card)]")}>
          {t.buy}
        </span>
      ) : null}
      {sample ? (
        <span className={cn(badge, "bg-foreground text-background")} data-testid="shop-sample">
          {sampleLabel}
        </span>
      ) : null}
    </span>
  );
}

/** «@pereval_kg»: the account that keeps the shop; leads to its profile. */
export function SellerNickname({
  username,
  className,
}: {
  username: string | null | undefined;
  className?: string;
}) {
  const lang = useLang();
  const t = useT().shop.sellers;
  if (!username) return null;
  return (
    <Link
      to={routeTo(lang, "/u/$username")}
      params={{ username }}
      aria-label={t.profile.replace("{name}", username)}
      data-testid="shop-seller-nickname"
      className={cn("inline-block font-semibold text-primary hover:underline", className)}
    >
      @{username}
    </Link>
  );
}

/**
 * An item of «Всё для туристов» in a list (docs/shop.md): the photo, the
 * title, «от 300 сом/день» or «2 500 сом», the shop and its city. `mode`
 * decides which price leads; `from` (a tour's slug) travels to the item page.
 */
export function ShopItemCard({
  item,
  mode,
  from,
  eager = false,
}: {
  item: ShopCard;
  mode?: ShopMode | undefined;
  from?: string | undefined;
  eager?: boolean;
}) {
  const lang = useLang();
  const Icon = shopIcon(null);
  return (
    <Link
      to={routeTo(lang, "/shop/$seller/$item")}
      params={{ seller: item.seller_slug, item: item.slug }}
      search={from ? { from } : {}}
      data-testid="shop-card"
      className="group flex h-full flex-col overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)]"
    >
      <div className="image-placeholder relative aspect-[4/3] overflow-hidden">
        {item.photo ? (
          <img
            src={item.photo}
            alt={item.title}
            loading={eager ? "eager" : "lazy"}
            decoding="async"
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <span className="flex h-full w-full items-center justify-center bg-secondary text-primary">
            <Icon className="h-10 w-10" aria-hidden />
          </span>
        )}
        <ShopBadges
          item={item}
          sample={isSampleShop(item.seller_slug)}
          className="absolute left-2.5 top-2.5"
        />
      </div>
      <div className="flex flex-1 flex-col p-3.5 sm:p-4">
        <h3 className="line-clamp-2 text-[15px] font-semibold leading-snug text-foreground sm:text-[16px]">
          {item.title}
        </h3>
        <p className="mt-1.5 text-[16px] font-bold text-foreground sm:text-[17px]">
          {shopPriceLabel(lang, item, mode)}
          <ApproxPrice
            som={shopPriceSom(item, mode) ?? 0}
            className="ml-1.5 text-[13px] font-normal"
          />
        </p>
        {/* «Перевал · @pereval_kg», then the shop's rating and its city: «★ 4,8 (12) · Бишкек». */}
        <p className="mt-auto truncate pt-2 text-[13px] text-muted-foreground">
          {[item.seller_name, item.seller_username ? `@${item.seller_username}` : null]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <p className="mt-0.5 flex min-w-0 items-center gap-1 text-[13px] text-muted-foreground">
          <ShopRating
            rating={item.seller_rating}
            reviews={item.seller_reviews}
            className="shrink-0"
          />
          {item.city ? <span className="truncate">· {item.city}</span> : null}
        </p>
      </div>
    </Link>
  );
}

/** The grid of cards: two in a row on a phone, up to four on a wide screen. */
export function ShopGrid({
  items,
  mode,
  from,
}: {
  items: ShopCard[];
  mode?: ShopMode | undefined;
  from?: string | undefined;
}) {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4">
      {items.map((item, i) => (
        <li key={item.id} className="min-w-0">
          <ShopItemCard item={item} mode={mode} from={from} eager={i < 4} />
        </li>
      ))}
    </ul>
  );
}
