import { Link } from "@tanstack/react-router";
import { ArrowLeft, Clock, EyeOff, Handshake, Info, MapPin } from "lucide-react";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { SellerNickname, ShopGrid } from "@/components/shop/ShopItemCard";
import { ShopWhatsAppButton } from "@/components/shop/ShopItemPage";
import { ShopRating, ShopSellerReviews } from "@/components/shop/ShopReviews";
import { SellerLogo } from "@/components/shop/ShopPage";
import { routeTo, useLang, useT } from "@/i18n";
import { isSampleShop, useShopSeller, type ShopSellerPage as SellerData } from "@/lib/shop";
import { useSiteFlags } from "@/lib/siteFlags";
import { keepWords } from "@/lib/typography";

/**
 * /shop/sellers/$slug in every language (docs/shop.md): the shop — what it
 * is, where, when it is open, its WhatsApp — and everything it shows.
 */
export function ShopSellerPage({
  slug,
  initial,
}: {
  slug: string;
  initial?: SellerData | null | undefined;
}) {
  const lang = useLang();
  const t = useT().shop;
  const query = useShopSeller(slug, lang, initial);
  const s = query.data;
  const rentOn = useSiteFlags().shop_rent;

  const back = (
    <Link
      to={routeTo(lang, "/shop")}
      className="inline-flex min-h-10 items-center gap-1.5 text-[15px] font-semibold text-primary hover:underline"
    >
      <ArrowLeft className="h-4 w-4" />
      {t.sellers.back}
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
  if (!s) {
    return (
      <section className="container-page section-y">
        {back}
        <h1 className="h2-display mt-6 text-foreground">{t.sellers.notFound}</h1>
        <p className="mt-3 max-w-xl text-[17px] text-muted-foreground">{t.sellers.notFoundText}</p>
      </section>
    );
  }

  return (
    <div className="container-page section-y">
      {back}
      {s.hidden ? (
        <p className="mt-4 flex items-center gap-2 rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[15px] text-foreground">
          <EyeOff className="h-4 w-4 shrink-0 text-warning" />
          {t.sellers.hidden}
        </p>
      ) : null}

      {isSampleShop(slug) ? (
        <p
          data-testid="shop-sample-note"
          className="mt-4 flex items-start gap-2 rounded-[12px] border border-border bg-secondary px-4 py-3 text-[15px] text-foreground"
        >
          <Info className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
          {t.sample.seller}
        </p>
      ) : null}

      <section className="mt-5 rounded-[20px] border border-border bg-card p-5 shadow-[var(--shadow-card)] md:p-8">
        <div className="flex flex-col gap-5 md:flex-row md:items-start md:gap-8">
          <SellerLogo seller={s} className="h-24 w-24 md:h-28 md:w-28" />
          <div className="min-w-0 flex-1">
            <p className="text-[14px] font-semibold text-primary">
              {t.sellers.kind[rentOn ? s.kind : "shop"]}
            </p>
            <h1 className="h1-display mt-1 text-foreground">{keepWords(s.name)}</h1>
            <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[16px] text-muted-foreground">
              <SellerNickname username={s.username} />
              <ShopRating rating={s.rating_avg} reviews={s.rating_count} words />
            </p>
            {s.description ? (
              <p className="mt-4 max-w-2xl whitespace-pre-line text-[16px] leading-relaxed text-foreground">
                {s.description}
              </p>
            ) : null}
            <ul className="mt-5 flex flex-col gap-2 text-[15px] text-foreground">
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
              {s.partner_slug ? (
                <li className="flex gap-2.5">
                  <Handshake className="mt-0.5 h-5 w-5 shrink-0 text-primary" aria-hidden />
                  <Link
                    to={routeTo(lang, "/partners/$slug")}
                    params={{ slug: s.partner_slug }}
                    className="font-semibold text-primary hover:underline"
                  >
                    {t.sellers.partner}
                  </Link>
                </li>
              ) : null}
            </ul>
            <ShopWhatsAppButton seller={s} className="mt-5 w-full sm:w-auto" />
          </div>
        </div>
      </section>

      <section className="mt-10">
        <h2 className="h2-display text-foreground">{t.sellers.itemsTitle}</h2>
        <div className="mt-6">
          {s.items.length ? (
            <ShopGrid items={s.items} />
          ) : (
            <p className="rounded-[16px] border border-dashed border-border bg-card px-5 py-8 text-[16px] text-muted-foreground">
              {t.sellers.noItems}
            </p>
          )}
        </div>
      </section>

      <ShopSellerReviews rating={s.rating_avg} total={s.rating_count} reviews={s.reviews ?? []} />
    </div>
  );
}
