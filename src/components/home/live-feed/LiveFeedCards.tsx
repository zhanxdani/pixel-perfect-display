import { Link } from "@tanstack/react-router";
import { ImageOff, Star } from "lucide-react";
import { ApproxPrice } from "@/components/ApproxPrice";
import { BattleTourPoints } from "@/components/battle/BattleTourPoints";
import { formatNumberIn, formatRatingIn, localePath, routeTo, useLang, useT } from "@/i18n";
import { nameInitials } from "@/lib/utils";
import { trackLiveFeedClick } from "@/lib/analytics";
import { contestPhotoUrl } from "@/lib/contests";
import { CARD_IMAGE_WIDTHS, getImageUrl, getSrcSet } from "@/lib/images";
import type { TourCardData } from "@/types/carousels";
import type { LiveComment, LivePost } from "@/types/living";
import { keepWords } from "@/lib/typography";

/*
 * The cards of «Что происходит на Tourricon» (docs/living-home.md, «Живая
 * лента»). Fixed sizes and aspect ratios: nothing shifts while pictures load.
 * `hidden` — a Marquee repeat: out of the tab order.
 */

/** A contest photo, 4:5, 240px: the author and the contest over a gradient → the entry page. */
export function FeedPostCard({ post, hidden }: { post: LivePost; hidden: boolean }) {
  const lang = useLang();
  const t = useT().home.liveFeed;
  const url = contestPhotoUrl(post);
  const author = post.instagram_handle ? `@${post.instagram_handle}` : post.author_name;
  return (
    <Link
      to={localePath(lang, post.href) as "/"}
      tabIndex={hidden ? -1 : undefined}
      onClick={() => trackLiveFeedClick("post")}
      className="image-placeholder group relative block aspect-[4/5] w-[240px] overflow-hidden rounded-[16px] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      {url ? (
        <img
          src={getImageUrl(url, { width: 480 })}
          srcSet={getSrcSet(url, [240, 480])}
          sizes="240px"
          alt={hidden ? "" : (post.title ?? t.postAlt.replace("{contest}", post.contest_title))}
          loading="lazy"
          decoding="async"
          draggable={false}
          className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
        />
      ) : (
        <span className="flex h-full items-center justify-center text-muted-foreground">
          <ImageOff className="h-6 w-6" />
        </span>
      )}
      {/* 80% at the text: white text stays AA (4.5:1) over a white photo. */}
      <span className="absolute inset-x-0 bottom-0 flex flex-col gap-0.5 bg-gradient-to-t from-foreground/85 via-foreground/60 to-transparent px-4 pb-4 pt-12 text-left">
        {author ? (
          <span className="truncate text-[15px] font-semibold text-card">{author}</span>
        ) : null}
        <span className="truncate text-[13px] text-card">{post.contest_title}</span>
      </span>
    </Link>
  );
}

/** A review, 360px: stars, the text, the author, the tour → the tour page. */
export function FeedCommentCard({ comment: c, hidden }: { comment: LiveComment; hidden: boolean }) {
  const lang = useLang();
  const dict = useT();
  const t = dict.home.liveFeed;
  const avatar = c.author_avatar_url;
  return (
    <article className="relative flex h-[260px] w-[360px] max-w-[82vw] flex-col gap-3 rounded-[16px] border border-border bg-card p-5 text-left shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)]">
      <div
        className="flex gap-0.5"
        role="img"
        aria-label={t.rating.replace("{rating}", String(c.rating))}
      >
        {Array.from({ length: 5 }, (_, i) => (
          <Star
            key={i}
            className={i < c.rating ? "h-4 w-4 fill-rating text-rating" : "h-4 w-4 text-border"}
          />
        ))}
      </div>
      <p lang={c.language} className="line-clamp-5 text-[15px] leading-relaxed text-foreground">
        {c.text}
      </p>
      {/* Reviews are never translated: say so when the page is in another language. */}
      {c.language && c.language !== lang && c.language in dict.langNames ? (
        <p className="-mt-1 text-[13px] text-muted-foreground">
          {dict.reviews.inLanguage.replace(
            "{lang}",
            dict.langNames[c.language as keyof typeof dict.langNames],
          )}
        </p>
      ) : null}
      <div className="mt-auto flex min-w-0 items-center gap-3">
        {avatar ? (
          <img
            src={avatar}
            alt=""
            loading="lazy"
            decoding="async"
            width={40}
            height={40}
            className="h-10 w-10 shrink-0 rounded-full object-cover"
          />
        ) : (
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-accent text-[15px] font-semibold text-primary">
            {nameInitials(c.author_display)}
          </span>
        )}
        <div className="min-w-0">
          <p className="truncate text-[14px] font-semibold text-foreground">{c.author_display}</p>
          {/* The whole card opens the tour: the link covers it (after:inset-0). */}
          <Link
            to={routeTo(lang, "/tours/$slug")}
            params={{ slug: c.tour_slug }}
            hash="reviews"
            tabIndex={hidden ? -1 : undefined}
            onClick={() => trackLiveFeedClick("comment")}
            className="block truncate text-[14px] font-semibold text-primary after:absolute after:inset-0 after:rounded-[16px] hover:underline focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-primary"
          >
            {c.tour_title}
          </Link>
        </div>
      </div>
    </article>
  );
}

/** A compact tour card, 280px: photo, title, rating or «Новый», price → the tour page. */
export function FeedTourCard({ tour, hidden }: { tour: TourCardData; hidden: boolean }) {
  const lang = useLang();
  const t = useT();
  const photo = tour.photos[0] ?? null;
  return (
    <Link
      to={routeTo(lang, "/tours/$slug")}
      params={{ slug: tour.slug }}
      tabIndex={hidden ? -1 : undefined}
      onClick={() => trackLiveFeedClick("tour")}
      className="group flex w-[280px] flex-col overflow-hidden rounded-[16px] border border-border bg-card text-left shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
    >
      <span className="image-placeholder relative block aspect-[4/3] overflow-hidden">
        {photo ? (
          <img
            src={getImageUrl(photo, { width: 400 })}
            srcSet={getSrcSet(photo, CARD_IMAGE_WIDTHS)}
            sizes="280px"
            alt=""
            loading="lazy"
            decoding="async"
            draggable={false}
            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <span className="flex h-full items-center justify-center text-muted-foreground">
            <ImageOff className="h-6 w-6" />
          </span>
        )}
        <BattleTourPoints tour={tour} />
      </span>
      <span className="flex flex-col gap-2 p-4">
        <span className="line-clamp-2 min-h-[44px] text-[16px] font-bold leading-snug text-foreground group-hover:text-primary">
          {keepWords(tour.title)}
        </span>
        <span className="flex items-center justify-between gap-3">
          <span className="text-[16px] font-bold text-foreground">
            {tour.price_kgs > 0
              ? t.catalog.from.replace("{price}", formatNumberIn(lang, tour.price_kgs))
              : t.catalog.free}
            <ApproxPrice som={tour.price_kgs} className="ml-1.5 text-[13px] font-normal" />
          </span>
          {tour.total_reviews > 0 ? (
            <span className="inline-flex items-center gap-1 text-[14px] text-muted-foreground">
              <Star className="h-4 w-4 fill-rating text-rating" />
              {formatRatingIn(lang, tour.average_rating)}
            </span>
          ) : (
            <span className="rounded-full bg-secondary px-2.5 py-0.5 text-[12px] font-semibold text-secondary-foreground">
              {t.home.liveFeed.newTour}
            </span>
          )}
        </span>
      </span>
    </Link>
  );
}
