import { Link } from "@tanstack/react-router";
import { ArrowRight, LayoutGrid, MapPin, Search, Store } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ShopGrid } from "@/components/shop/ShopItemCard";
import { ShopRating } from "@/components/shop/ShopReviews";
import { shopIcon } from "@/components/shop/shopIcons";
import { RamFace } from "@/components/tours/TourWizardParts";
import { routeTo, useLang, useT } from "@/i18n";
import {
  isSampleShop,
  SHOP_MAX_ITEMS,
  SHOP_PAGE_SIZE,
  useShopHome,
  useShopItems,
  type ShopHome,
  type ShopItems,
  type ShopMode,
  type ShopSearch,
  type ShopSeller,
} from "@/lib/shop";
import { useSiteFlags } from "@/lib/siteFlags";
import { cn } from "@/lib/utils";

export type ShopLoaderData = { home: ShopHome | null; items: ShopItems | null };

/**
 * /shop, /en/shop, /ky/shop — «Всё для туристов» (docs/shop.md): the search,
 * the categories, «Напрокат | Купить | Все» with the city, the cards, the
 * shops and «Станьте партнёром». Every filter is in the address.
 */
export function ShopPage({
  search,
  initial,
  onSearch,
}: {
  search: ShopSearch;
  initial: ShopLoaderData;
  onSearch: (patch: Partial<Record<keyof ShopSearch, string | undefined>>) => void;
}) {
  const lang = useLang();
  const t = useT().shop;
  const home = useShopHome(lang, initial.home);
  // Rent switched off for the whole site: no «Напрокат | Купить».
  const flags = useSiteFlags();
  // «Показать ещё» holds for the filters it was pressed with; new filters start from the first page.
  const filterKey = [search.category, search.mode, search.city, search.q].join("|");
  const [more, setMore] = useState({ key: filterKey, limit: SHOP_PAGE_SIZE });
  const limit = more.key === filterKey ? more.limit : SHOP_PAGE_SIZE;
  const items = useShopItems(lang, search, limit, limit === SHOP_PAGE_SIZE ? initial.items : null);
  const [text, setText] = useState(search.q ?? "");
  useEffect(() => setText(search.q ?? ""), [search.q]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    onSearch({ q: text.trim() || undefined });
  };
  const filtered = !!(search.category || search.mode || search.city || search.q);
  const categories = (home.data?.categories ?? []).filter((c) => c.items > 0);
  const cities = home.data?.cities ?? [];
  const total = items.data?.total ?? 0;
  const empty = !!home.data && home.data.total === 0;

  return (
    <div className="container-page section-y">
      <section className="relative overflow-hidden rounded-[24px] bg-secondary px-5 py-8 sm:px-8 md:px-12 md:py-12">
        <div className="flex items-start gap-4 md:items-center md:gap-6">
          <RamFace className="h-14 w-14 border-2 border-card shadow-[var(--shadow-card)] md:h-20 md:w-20" />
          <div className="min-w-0">
            <h1 className="h1-display text-foreground">{t.title}</h1>
            <p className="mt-2 max-w-2xl text-[16px] text-muted-foreground md:text-[18px]">
              {flags.shop_rent ? t.subtitle : t.subtitleNoRent}
            </p>
          </div>
        </div>
        <form onSubmit={submit} role="search" className="mt-6 flex max-w-2xl gap-2">
          <label className="relative block min-w-0 flex-1">
            <span className="sr-only">{t.searchLabel}</span>
            <Search className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder={t.searchPlaceholder}
              maxLength={80}
              className="h-12 w-full rounded-[12px] border border-input bg-card pl-12 pr-4 text-[16px] text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            />
          </label>
          <button
            type="submit"
            className="press inline-flex h-12 shrink-0 items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90"
          >
            {t.searchSubmit}
          </button>
        </form>
      </section>

      {categories.length ? (
        <nav aria-label={t.categoriesLabel} className="mt-6">
          <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
            <li className="shrink-0">
              <CategoryChip
                active={!search.category}
                onClick={() => onSearch({ category: undefined })}
                icon={LayoutGrid}
                label={t.allCategories}
              />
            </li>
            {categories.map((c) => (
              <li key={c.slug} className="shrink-0">
                <CategoryChip
                  active={search.category === c.slug}
                  onClick={() =>
                    onSearch({ category: search.category === c.slug ? undefined : c.slug })
                  }
                  icon={shopIcon(c.icon)}
                  label={c.name}
                  count={c.items}
                />
              </li>
            ))}
          </ul>
        </nav>
      ) : null}

      <div className="mt-5 flex flex-wrap items-center gap-3">
        {flags.shop_rent ? (
          <ModeSwitch value={search.mode} onChange={(mode) => onSearch({ mode })} />
        ) : null}
        {cities.length > 1 || search.city ? (
          <label className="relative">
            <span className="sr-only">{t.city.label}</span>
            <MapPin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <select
              value={search.city ?? ""}
              onChange={(e) => onSearch({ city: e.target.value || undefined })}
              className="h-11 appearance-none rounded-[12px] border border-input bg-card pl-9 pr-8 text-[15px] font-medium text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            >
              <option value="">{t.city.all}</option>
              {[...new Set([...cities, ...(search.city ? [search.city] : [])])].map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        {items.data && !empty ? (
          <p className="ml-auto text-[14px] text-muted-foreground" data-testid="shop-found">
            {t.found.replace("{n}", String(total))}
          </p>
        ) : null}
      </div>

      <section className="mt-6" aria-busy={items.isFetching}>
        {items.isError ? (
          <ErrorBlock onRetry={() => void items.refetch()} />
        ) : !items.data ? (
          <CardsSkeleton />
        ) : items.data.items.length === 0 ? (
          <div className="rounded-[16px] border border-dashed border-border bg-card px-5 py-10 text-center">
            <p className="mx-auto max-w-xl text-[16px] text-foreground" data-testid="shop-empty">
              {empty ? t.soon : t.empty}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-3">
              {filtered ? (
                <button
                  type="button"
                  onClick={() =>
                    onSearch({
                      category: undefined,
                      mode: undefined,
                      city: undefined,
                      q: undefined,
                    })
                  }
                  className="inline-flex h-11 items-center rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground hover:bg-secondary"
                >
                  {t.reset}
                </button>
              ) : null}
              {empty ? null : (
                <Link
                  to={routeTo(lang, "/about")}
                  hash="contacts"
                  className="inline-flex h-11 items-center rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90"
                >
                  {t.emptyContact}
                </Link>
              )}
            </div>
          </div>
        ) : (
          <>
            <ShopGrid items={items.data.items} mode={search.mode} from={search.from} />
            {total > items.data.items.length && limit < SHOP_MAX_ITEMS ? (
              <div className="mt-8 flex justify-center">
                <button
                  type="button"
                  disabled={items.isFetching}
                  onClick={() => setMore({ key: filterKey, limit: limit + SHOP_PAGE_SIZE })}
                  className="press inline-flex h-12 items-center rounded-[12px] border border-border bg-card px-6 text-[15px] font-semibold text-foreground hover:bg-secondary disabled:opacity-60"
                >
                  {t.more}
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>

      {home.data?.sellers.length ? (
        <section className="mt-14">
          <h2 className="h2-display text-foreground">{t.sellers.title}</h2>
          <ul className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {home.data.sellers.map((s) => (
              <li key={s.id}>
                <SellerCard seller={s} items={s.items} />
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="mt-14 flex flex-col items-start gap-4 rounded-[20px] border border-primary/30 bg-card p-6 shadow-[var(--shadow-card)] md:flex-row md:items-center md:justify-between md:p-8">
        <div className="min-w-0">
          <h2 className="text-[20px] font-bold leading-snug text-foreground md:text-[22px]">
            {t.partner.title}
          </h2>
          <p className="mt-1.5 max-w-2xl text-[15px] text-muted-foreground">{t.partner.text}</p>
        </div>
        <Link
          to={routeTo(lang, "/about")}
          hash="contacts"
          data-testid="shop-sell-link"
          className="press inline-flex h-12 shrink-0 items-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90"
        >
          {t.partner.cta}
          <ArrowRight className="h-4 w-4" />
        </Link>
      </section>
    </div>
  );
}

function CategoryChip({
  active,
  onClick,
  icon: Icon,
  label,
  count,
}: {
  active: boolean;
  onClick: () => void;
  icon: typeof Store;
  label: string;
  count?: number;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      className={cn(
        "press inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-[14px] font-semibold transition-colors duration-150",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-foreground hover:bg-secondary",
      )}
    >
      <Icon className="h-4 w-4" aria-hidden />
      {label}
      {count !== undefined ? (
        <span
          className={cn("text-[13px] font-medium", active ? "opacity-80" : "text-muted-foreground")}
        >
          {count}
        </span>
      ) : null}
    </button>
  );
}

/** «Все | Напрокат | Купить». */
function ModeSwitch({
  value,
  onChange,
}: {
  value: ShopMode | undefined;
  onChange: (mode: ShopMode | undefined) => void;
}) {
  const t = useT().shop.mode;
  const options: { id: ShopMode | undefined; label: string }[] = [
    { id: undefined, label: t.all },
    { id: "rent", label: t.rent },
    { id: "buy", label: t.buy },
  ];
  return (
    <div
      role="group"
      aria-label={t.label}
      className="inline-flex rounded-[12px] border border-border bg-card p-1"
    >
      {options.map((o) => (
        <button
          key={o.id ?? "all"}
          type="button"
          aria-pressed={value === o.id}
          data-testid={`shop-mode-${o.id ?? "all"}`}
          onClick={() => onChange(o.id)}
          className={cn(
            "h-9 rounded-[9px] px-3.5 text-[14px] font-semibold transition-colors duration-150",
            value === o.id
              ? "bg-primary text-primary-foreground"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A shop in «Магазины и прокаты». */
export function SellerCard({ seller: s, items }: { seller: ShopSeller; items?: number }) {
  const lang = useLang();
  const t = useT().shop.sellers;
  const sample = useT().shop.sample.badge;
  // Rent switched off for the whole site: every shop reads as a shop.
  const rentOn = useSiteFlags().shop_rent;
  return (
    <Link
      to={routeTo(lang, "/shop/sellers/$slug")}
      params={{ slug: s.slug }}
      className="flex h-full items-center gap-4 rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)]"
    >
      <SellerLogo seller={s} className="h-14 w-14" />
      <span className="min-w-0">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[16px] font-semibold text-foreground">{s.name}</span>
          {/* A sample shop (docs/shop.md, «Пробные магазины»). */}
          {isSampleShop(s.slug) ? (
            <span
              data-testid="shop-sample"
              className="inline-flex h-5 shrink-0 items-center rounded-full bg-foreground px-2 text-[11px] font-semibold leading-none text-background"
            >
              {sample}
            </span>
          ) : null}
        </span>
        <span className="block truncate text-[14px] text-muted-foreground">
          {[t.kind[rentOn ? s.kind : "shop"], s.city].filter(Boolean).join(" · ")}
        </span>
        <ShopRating
          rating={s.rating_avg}
          reviews={s.rating_count}
          className="text-[13px] text-muted-foreground"
        />
        {items !== undefined ? (
          <span className="block text-[13px] text-muted-foreground">
            {t.items.replace("{n}", String(items))}
          </span>
        ) : null}
      </span>
    </Link>
  );
}

export function SellerLogo({ seller: s, className }: { seller: ShopSeller; className?: string }) {
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-[12px] border border-border bg-secondary text-primary",
        className,
      )}
    >
      {s.logo_url ? (
        <img src={s.logo_url} alt="" loading="lazy" className="h-full w-full object-cover" />
      ) : (
        <Store className="h-1/2 w-1/2" aria-hidden />
      )}
    </span>
  );
}

function CardsSkeleton() {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4" aria-hidden>
      {Array.from({ length: 8 }, (_, i) => (
        <li key={i} className="overflow-hidden rounded-[16px] border border-border bg-card">
          <div className="image-placeholder relative aspect-[4/3]" />
          <div className="space-y-2 p-4">
            <div className="h-4 w-3/4 rounded bg-muted" />
            <div className="h-4 w-1/2 rounded bg-muted" />
          </div>
        </li>
      ))}
    </ul>
  );
}
