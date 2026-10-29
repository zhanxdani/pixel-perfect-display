import { Pause, Play } from "lucide-react";
import { useEffect, useRef } from "react";
import { CarouselArrows, CarouselRow } from "@/components/CarouselSection";
import { FEED_PAUSED_KEY, useRowsPaused } from "@/components/home/hero/rows";
import { FeaturedReviewCard } from "@/components/home/HomeFeedBlocks";
import { HomeTabs, type HomeTab } from "@/components/home/HomeTabs";
import { FeedPostCard } from "@/components/home/live-feed/LiveFeedCards";
import { FEED_ROW_MIN, useStableOrder } from "@/components/home/live-feed/order";
import { Marquee } from "@/components/marquee/Marquee";
import { useCarouselControls } from "@/hooks/use-carousel-controls";
import { usePageIdle } from "@/hooks/use-page-idle";
import { useLang, useT } from "@/i18n";
import { trackHomeTabSelect, trackLiveFeedView } from "@/lib/analytics";
import { useLiveFeed } from "@/lib/livingHome";
import type { FeaturedReview } from "@/types/carousels";
import type { LivePost } from "@/types/living";

const NO_POSTS: LivePost[] = [];
const REVIEW_ITEM = "basis-[82%] pl-3 sm:basis-[43.5%] lg:basis-1/3 lg:pl-6";

/**
 * «Что происходит на Tourricon» (docs/living-home.md, «Живая лента»): two
 * tabs — «Отзывы», a carousel of the feed's best reviews that never moves by
 * itself, and «Фото конкурсов», one moving row of contest photos from
 * get_live_feed. A tab without data is not shown; nor is the block without
 * tabs. «Пауза» stands in the header while the photos are shown.
 *
 * The live feed's other two rows — reviews (FeedCommentCard) and more tours
 * (live-feed FeedTourCard) — are no longer on the home page: they repeated
 * the «Отзывы» tab and «Туры на Tourricon». get_live_feed still returns them.
 */
export function LiveFeedSection({ reviews }: { reviews: FeaturedReview[] }) {
  const lang = useLang();
  const t = useT();
  // Below the hero: loads once the page is idle, so it never competes with the first paint.
  const idle = usePageIdle();
  const feed = useLiveFeed(lang, { enabled: idle });
  const posts = useStableOrder(feed.data?.posts ?? NO_POSTS, (p) => p.id);
  const [paused, setPaused] = useRowsPaused(FEED_PAUSED_KEY);
  const controls = useCarouselControls();
  const f = t.home.liveFeed;

  const tabs: HomeTab[] = [];
  if (reviews.length > 0) {
    tabs.push({
      key: "reviews",
      label: t.home.lifeTabs.reviews,
      content: (shown) =>
        shown ? (
          <CarouselRow
            label={t.home.reviewsTitle}
            items={reviews}
            sectionKey="reviews"
            controls={controls}
            itemClassName={REVIEW_ITEM}
            getKey={(r) => r.id}
            renderItem={(r) => <FeaturedReviewCard r={r} />}
          />
        ) : (
          <ul>
            {reviews.map((r) => (
              <li key={r.id}>
                <FeaturedReviewCard r={r} />
              </li>
            ))}
          </ul>
        ),
    });
  }
  if (posts.length >= FEED_ROW_MIN) {
    tabs.push({
      key: "photos",
      label: t.home.lifeTabs.photos,
      content: (shown) => (shown ? <PhotosRow posts={posts} paused={paused} /> : null),
    });
  }
  if (tabs.length === 0) return null;

  return (
    <HomeTabs
      id="live-feed"
      title={f.title}
      tabs={tabs}
      storageKey="tourricon:home-tab:life"
      onChange={(key) => trackHomeTabSelect("life", key)}
      headerExtra={(key) =>
        key === "photos" ? (
          <button
            type="button"
            onClick={() => setPaused(!paused)}
            title={paused ? f.playLabel : f.pauseLabel}
            className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:border-foreground/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
            {paused ? f.play : f.pause}
          </button>
        ) : (
          <CarouselArrows controls={controls} />
        )
      }
    />
  );
}

/**
 * The contest photos: one row moving left, edge to edge. live_feed_view
 * (rows_visible 1) once per page view, when a third of it is on screen.
 */
function PhotosRow({ posts, paused }: { posts: LivePost[]; paused: boolean }) {
  const f = useT().home.liveFeed;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        trackLiveFeedView(1);
        io.disconnect();
      },
      { threshold: 0.3 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, []);

  return (
    <div ref={ref} className="tab-item mx-[calc(50%-50vw)]">
      <Marquee
        items={posts}
        getKey={(p) => p.id}
        renderItem={(p, { hidden }) => <FeedPostCard post={p} hidden={hidden} />}
        direction="left"
        speed={36}
        gap={16}
        ariaLabel={f.postsLabel}
        paused={paused}
        className="py-2"
      />
    </div>
  );
}
