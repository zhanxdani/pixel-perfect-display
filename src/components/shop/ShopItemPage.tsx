import { Link } from "@tanstack/react-router";
import { ArrowLeft, Clock, EyeOff, Info, MapPin } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ApproxPrice } from "@/components/ApproxPrice";
import { WhatsAppLogo } from "@/components/auth/WhatsAppSignIn";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { SellerNickname, ShopBadges, ShopGrid } from "@/components/shop/ShopItemCard";
import { SellerLogo } from "@/components/shop/ShopPage";
import { ShopRating } from "@/components/shop/ShopReviews";
import { ShopRequestForm } from "@/components/shop/ShopRequestForm";
import { shopIcon } from "@/components/shop/shopIcons";
import { count, formatNumberIn, localePath, routeTo, UNITS, useLang, useT } from "@/i18n";
import { waLink } from "@/lib/contactLinks";
import { absolute } from "@/lib/seo";
import {
  isSampleShop,
  shopPriceLabel,
  trackShop,
  useShopItem,
  type ShopItem,
  type ShopMode,
  type ShopSeller,
} from "@/lib/shop";
import { useSiteFlags } from "@/lib/siteFlags";
import { keepWords } from "@/lib/typography";
import { cn } from "@/lib/utils";

/**
 * /shop/$seller/$item in every language (docs/shop.md): the photos, the
 * prices (a day's rent, the deposit, the shortest rent, the sale price), the
 * sizes, the description, where to pick the thing up with the shop's
 * WhatsApp, the request form and similar things.
 */
export function ShopItemPage({
  seller,
  slug,
  initial,
  mode,
  from,
}: {
  seller: string;
  slug: string;
  initial?: ShopItem | null | undefined;
  mode?: ShopMode | undefined;
  from?: string | undefined;
}) {
  const lang = useLang();
  const t = useT().shop;
  const query = useShopItem(seller, slug, lang, initial);
  const item = query.data;

  // One view per visitor a day (track_shop).
  useEffect(() => {
    if (item && !item.hidden) trackShop(item.id, "view");
  }, [item?.id, item?.hidden]); // eslint-disable-line react-hooks/exhaustive-deps

  // Back from signing in: straight to the form.
  useEffect(() => {
    if (item && window.location.hash === "#shop-request") {
      document.getElementById("shop-request")?.scrollIntoView({ block: "start" });
    }
  }, [item?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const back = (
    <Link
      to={routeTo(lang, "/shop")}
      search={from ? { from } : {}}
      className="inline-flex min-h-10 items-center gap-1.5 text-[15px] font-semibold text-primary hover:underline"
    >
      <ArrowLeft className="h-4 w-4" />
      {t.item.back}
    </Link>
  );

  if (query.isPending) {
    return (
      <div className="container-page section-y">
        <LoadingBlock />
      </div>
    );
  }
  if (query.isError) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void query.refetch()} />
      </div>
    );
  }
  if (!item) {
    return (
      <section className="container-page section-y">
        {back}
        <h1 className="h2-display mt-6 text-foreground">{t.item.notFound}</h1>
        <p className="mt-3 max-w-xl text-[17px] text-muted-foreground">{t.item.notFoundText}</p>
      </section>
    );
  }

  // A thing of a sample shop: marked «Пример», no requests (docs/shop.md, «Пробные магазины»).
  const sample = isSampleShop(seller);
  const days = (n: number) => count(lang, n, UNITS.day);
  const n = (v: number) => formatNumberIn(lang, v);

  return (
    <div className="container-page section-y">
      {back}
      {item.hidden ? (
        <p
          data-testid="shop-item-hidden"
          className="mt-4 flex items-center gap-2 rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[15px] text-foreground"
        >
          <EyeOff className="h-4 w-4 shrink-0 text-warning" />
          {/* A shop's thing the staff have not published yet says why it is not on the site. */}
          {item.status && item.status !== "published"
            ? t.item.notPublished[item.status]
            : t.item.hidden}
        </p>
      ) : null}

      {sample ? (
        <p
          data-testid="shop-sample-note"
          className="mt-4 flex items-start gap-2 rounded-[12px] border border-border bg-secondary px-4 py-3 text-[15px] text-foreground"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
          {t.sample.item}
        </p>
      ) : null}

      {/* A phone: the photos and the prices, the form, then the texts. From 1024 px the
          form is a column of its own that stays on screen. */}
      <div className="mt-5 grid gap-8 lg:grid-cols-[minmax(0,1fr)_400px] lg:gap-x-10">
        <div className="min-w-0 lg:col-start-1">
          <Gallery item={item} />

          <div className="mt-6">
            <Link
              to={routeTo(lang, "/shop")}
              search={{ category: item.category.slug }}
              className="text-[14px] font-semibold text-primary hover:underline"
            >
              {item.category.name}
            </Link>
            <h1 className="h1-display mt-1 text-foreground" data-testid="shop-item-title">
              {keepWords(item.title)}
            </h1>
            <ShopBadges item={item} sample={sample} className="mt-3" />
          </div>

          <dl className="mt-6 grid gap-3 sm:grid-cols-2">
            {item.rent_price_day != null ? (
              <div
                className="rounded-[16px] border border-border bg-card p-4"
                data-testid="shop-rent-price"
              >
                <dt className="text-[14px] font-semibold text-muted-foreground">
                  {t.item.rentTitle}
                </dt>
                <dd className="mt-1 text-[22px] font-bold text-foreground">
                  {t.price.day.replace("{price}", n(item.rent_price_day))}
                  <ApproxPrice som={item.rent_price_day} className="ml-2 text-[15px] font-normal" />
                </dd>
                {item.rent_deposit ? (
                  <dd className="mt-1 text-[14px] text-muted-foreground">
                    {t.item.deposit.replace("{price}", n(item.rent_deposit))}. {t.item.depositHint}
                  </dd>
                ) : null}
                {item.rent_min_days > 1 ? (
                  <dd className="text-[14px] text-muted-foreground">
                    {t.item.minDays.replace("{days}", days(item.rent_min_days))}
                  </dd>
                ) : null}
              </div>
            ) : null}
            {item.sale_price != null ? (
              <div
                className="rounded-[16px] border border-border bg-card p-4"
                data-testid="shop-sale-price"
              >
                <dt className="text-[14px] font-semibold text-muted-foreground">
                  {t.item.buyTitle}
                </dt>
                <dd className="mt-1 text-[22px] font-bold text-foreground">
                  {t.price.som.replace("{price}", n(item.sale_price))}
                  <ApproxPrice som={item.sale_price} className="ml-2 text-[15px] font-normal" />
                </dd>
              </div>
            ) : null}
          </dl>

          {item.sizes.length ? (
            <p className="mt-5 text-[15px] text-foreground">
              <span className="font-semibold">{t.item.sizes}:</span> {item.sizes.join(", ")}
            </p>
          ) : null}
          <p className="mt-1.5 text-[15px] text-muted-foreground">
            {item.quantity != null
              ? t.item.quantity.replace("{n}", String(item.quantity))
              : t.item.quantityAsk}
          </p>
        </div>

        <aside className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">
          <div
            id="shop-request"
            className="scroll-mt-28 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] sm:p-6 lg:sticky lg:top-28"
          >
            {sample ? (
              <>
                <h2 className="text-[20px] font-bold text-foreground">{t.sample.requestTitle}</h2>
                <p className="mt-1 text-[15px] text-muted-foreground">{t.sample.request}</p>
              </>
            ) : (
              <>
                <h2 className="text-[20px] font-bold text-foreground">{t.request.title}</h2>
                <p className="mb-4 mt-1 text-[15px] text-muted-foreground">
                  {shopPriceLabel(lang, item, mode)}
                </p>
                <ShopRequestForm key={item.id} item={item} initialMode={mode} fromTour={from} />
              </>
            )}
          </div>
        </aside>

        <div className="min-w-0 lg:col-start-1">
          {item.description ? (
            <section>
              <h2 className="text-[20px] font-bold text-foreground">{t.item.description}</h2>
              <p className="mt-3 max-w-2xl whitespace-pre-line text-[16px] leading-relaxed text-foreground">
                {item.description}
              </p>
            </section>
          ) : null}

          <section className={item.description ? "mt-8" : undefined}>
            <h2 className="text-[20px] font-bold text-foreground">{t.item.pickup}</h2>
            <SellerBlock seller={item.seller} item={item} className="mt-3" />
          </section>
        </div>
      </div>

      {item.similar.length ? (
        <section className="mt-14">
          <h2 className="h2-display text-foreground">{t.item.similar}</h2>
          <div className="mt-6">
            <ShopGrid items={item.similar} from={from} />
          </div>
        </section>
      ) : null}

      {sample ? null : <RequestBar item={item} mode={mode} />}
    </div>
  );
}

function Gallery({ item }: { item: ShopItem }) {
  const t = useT().shop.item;
  const [index, setIndex] = useState(0);
  const Icon = shopIcon(null);
  const photo = item.photos[index] ?? item.photos[0];
  return (
    <div>
      <div className="image-placeholder relative aspect-[4/3] overflow-hidden rounded-[20px] border border-border">
        {photo ? (
          <img
            src={photo}
            alt={t.photoAlt.replace("{title}", item.title).replace("{n}", String(index + 1))}
            className="h-full w-full object-cover"
            data-testid="shop-item-photo"
          />
        ) : (
          <span className="flex h-full w-full flex-col items-center justify-center gap-3 bg-secondary text-primary">
            <Icon className="h-14 w-14" aria-hidden />
            <span className="text-[14px] text-muted-foreground">{t.noPhoto}</span>
          </span>
        )}
      </div>
      {item.photos.length > 1 ? (
        <ul className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {item.photos.map((p, i) => (
            <li key={p} className="shrink-0">
              <button
                type="button"
                aria-label={t.photoAlt.replace("{title}", item.title).replace("{n}", String(i + 1))}
                aria-pressed={i === index}
                onClick={() => setIndex(i)}
                className={cn(
                  "block h-16 w-20 overflow-hidden rounded-[10px] border-2 transition-colors duration-150",
                  i === index ? "border-primary" : "border-transparent hover:border-border",
                )}
              >
                <img src={p} alt="" loading="lazy" className="h-full w-full object-cover" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

/** «Написать в WhatsApp» to the shop with a ready message naming the thing; the click is counted. */
export function ShopWhatsAppButton({
  seller,
  item,
  className,
}: {
  seller: ShopSeller;
  item?: { id: string; slug: string; title: string } | undefined;
  className?: string;
}) {
  const lang = useLang();
  const t = useT().shop;
  if (!seller.whatsapp) return null;
  const path = item ? `/shop/${seller.slug}/${item.slug}` : `/shop/sellers/${seller.slug}`;
  const message = t.whatsappMessage
    .replace("{title}", item?.title ?? seller.name)
    .replace("{url}", absolute(localePath(lang, path)));
  return (
    <a
      href={waLink(seller.whatsapp, message)}
      target="_blank"
      rel="noopener noreferrer"
      data-testid="shop-whatsapp"
      onClick={() => (item ? trackShop(item.id, "whatsapp") : undefined)}
      className={cn(
        "press inline-flex h-12 items-center justify-center gap-2 rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground hover:bg-secondary active:bg-secondary",
        className,
      )}
    >
      <WhatsAppLogo className="h-5 w-5" />
      {t.whatsapp}
    </a>
  );
}

/** The shop on an item's page: where it is, when it is open, how to write to it. */
function SellerBlock({
  seller: s,
  item,
  className,
}: {
  seller: ShopSeller;
  item: ShopItem;
  className?: string;
}) {
  const lang = useLang();
  const rentOn = useSiteFlags().shop_rent;
  const t = useT().shop;
  return (
    <div
      className={cn(
        "rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]",
        className,
      )}
      data-testid="shop-seller"
    >
      <div className="flex items-center gap-4">
        <SellerLogo seller={s} className="h-14 w-14" />
        <div className="min-w-0">
          <Link
            to={routeTo(lang, "/shop/sellers/$slug")}
            params={{ slug: s.slug }}
            className="block truncate text-[17px] font-semibold text-foreground hover:text-primary"
          >
            {s.name}
          </Link>
          <p className="text-[14px] text-muted-foreground">
            {t.sellers.kind[rentOn ? s.kind : "shop"]}
            {s.username ? " · " : null}
            <SellerNickname username={s.username} />
          </p>
          <ShopRating
            rating={s.rating_avg}
            reviews={s.rating_count}
            className="text-[14px] text-muted-foreground"
          />
        </div>
      </div>
      <ul className="mt-4 flex flex-col gap-2 text-[15px] text-foreground">
        {s.city || s.address ? (
          <li className="flex gap-2.5">
            <MapPin className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
            <span>{[s.city, s.address].filter(Boolean).join(", ")}</span>
          </li>
        ) : null}
        {s.hours ? (
          <li className="flex gap-2.5">
            <Clock className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
            <span>
              <span className="sr-only">{t.item.hours}: </span>
              {s.hours}
            </span>
          </li>
        ) : null}
      </ul>
      <div className="mt-4 flex flex-col gap-2 sm:flex-row">
        <ShopWhatsAppButton seller={s} item={item} className="sm:flex-1" />
        <Link
          to={routeTo(lang, "/shop/sellers/$slug")}
          params={{ slug: s.slug }}
          className="press inline-flex h-12 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground hover:bg-secondary sm:flex-1"
        >
          {t.item.sellerPage}
        </Link>
      </div>
    </div>
  );
}

/**
 * Phones: the price and «Оставить заявку» stay at hand while the form (below
 * the photos and the texts) is off screen; the button scrolls to it.
 */
function RequestBar({ item, mode }: { item: ShopItem; mode?: ShopMode | undefined }) {
  const lang = useLang();
  const t = useT().shop;
  const [mounted, setMounted] = useState(false);
  const [formInView, setFormInView] = useState(true);
  const observed = useRef(false);
  useEffect(() => {
    setMounted(true);
    const el = document.getElementById("shop-request");
    if (!el || typeof IntersectionObserver === "undefined" || observed.current) return;
    observed.current = true;
    const observer = new IntersectionObserver(([entry]) => setFormInView(!!entry?.isIntersecting));
    observer.observe(el);
    return () => {
      observed.current = false;
      observer.disconnect();
    };
  }, [item.id]);
  if (!mounted || formInView) return null;
  return createPortal(
    <div
      data-shop-bar
      className="app-floating fixed z-30 flex items-center gap-3 rounded-[16px] border border-border bg-card py-2.5 pl-4 pr-2.5 shadow-[var(--shadow-card-hover)] lg:hidden"
      style={{ bottom: "max(var(--tabbar-offset), calc(12px + var(--safe-bottom)))" }}
    >
      <p className="min-w-0 flex-1 truncate text-[16px] font-bold text-foreground">
        {shopPriceLabel(lang, item, mode)}
      </p>
      <button
        type="button"
        onClick={() =>
          document
            .getElementById("shop-request")
            ?.scrollIntoView({ behavior: "smooth", block: "start" })
        }
        className="press inline-flex min-h-11 shrink-0 items-center justify-center rounded-[12px] bg-primary px-4 py-2 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90"
      >
        {t.request.cta}
      </button>
    </div>,
    document.body,
  );
}
