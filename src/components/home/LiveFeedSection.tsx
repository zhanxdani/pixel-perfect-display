import { Pause, Play } from "lucide-react";
import { useCallback, useEffect, useRef } from "react";
import { FEED_PAUSED_KEY, useRowsPaused } from "@/components/home/hero/rows";
import {
  FeedCommentCard,
  FeedPostCard,
  FeedTourCard,
} from "@/components/home/live-feed/LiveFeedCards";
import { FEED_ROW_MIN, useStableOrder } from "@/components/home/live-feed/order";
import { Marquee } from "@/components/marquee/Marquee";
import { usePageIdle } from "@/hooks/use-page-idle";
import { revealStep, useReveal } from "@/hooks/use-reveal";
import { useLang, useT } from "@/i18n";
import { trackLiveFeedView } from "@/lib/analytics";
import { useLiveFeed } from "@/lib/livingHome";
import type { TourCardData } from "@/types/carousels";
import type { LiveComment, LivePost } from "@/types/living";

const NO_POSTS: LivePost[] = [];
const NO_COMMENTS: LiveComment[] = [];
const NO_TOURS: TourCardData[] = [];

/**
 * «Что происходит на Tourricon» (docs/living-home.md, «Живая лента»): three
 * moving rows from one get_live_feed call — contest photos to the left,
 * reviews to the right, more tours to the left. A row with fewer than four
 * items is not shown, nor is the section without rows. One «Пауза» stops all
 * three; each row also stops by the Marquee's own rules.
 */
export function LiveFeedSection() {
  const lang = useLang();
  const t = useT().home.liveFeed;
  // Below the hero: loads once the page is idle, so it never competes with the first paint.
  const idle = usePageIdle();
  const feed = useLiveFeed(lang, { enabled: idle });
  const posts = useStableOrder(feed.data?.posts ?? NO_POSTS, (p) => p.id);
  const comments = useStableOrder(feed.data?.comments ?? NO_COMMENTS, (c) => c.id);
  const tours = useStableOrder(feed.data?.tours ?? NO_TOURS, (x) => x.id);
  const [paused, setPaused] = useRowsPaused(FEED_PAUSED_KEY);

  const showPosts = posts.length >= FEED_ROW_MIN;
  const showComments = comments.length >= FEED_ROW_MIN;
  const showTours = tours.length >= FEED_ROW_MIN;
  const rowsVisible = Number(showPosts) + Number(showComments) + Number(showTours);
  const shown = rowsVisible > 0;

  const sectionRef = useRef<HTMLElement | null>(null);
  const revealRef = useReveal<HTMLElement>();
  const setSection = useCallback(
    (el: HTMLElement | null) => {
      sectionRef.current = el;
      const stop = revealRef(el);
      return () => {
        stop?.();
        sectionRef.current = null;
      };
    },
    [revealRef],
  );

  // live_feed_view: once per page view, when a third of the section is on screen.
  const viewed = useRef(false);
  const rowsRef = useRef(rowsVisible);
  rowsRef.current = rowsVisible;
  useEffect(() => {
    const el = sectionRef.current;
    if (!el || viewed.current) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        viewed.current = true;
        trackLiveFeedView(rowsRef.current);
        io.disconnect();
      },
      { threshold: 0.3 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [shown]);

  if (!shown) return null;

  let step = 0;
  return (
    <section ref={setSection} aria-labelledby="live-feed-title" className="py-10 md:py-12">
      <div className="container-page flex items-end justify-between gap-4">
        <h2 id="live-feed-title" className="reveal-title h2-display min-w-0 text-foreground">
          {t.title}
        </h2>
        <button
          type="button"
          onClick={() => setPaused(!paused)}
          title={paused ? t.playLabel : t.pauseLabel}
          className="inline-flex h-11 shrink-0 items-center gap-2 rounded-full border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:border-foreground/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
        >
          {paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
          {paused ? t.play : t.pause}
        </button>
      </div>

      <div className="mt-6 flex flex-col gap-2 md:gap-4">
        {showPosts ? (
          <div className="reveal-up" style={revealStep(step++)}>
            <Marquee
              items={posts}
              getKey={(p) => p.id}
              renderItem={(p, { hidden }) => <FeedPostCard post={p} hidden={hidden} />}
              direction="left"
              speed={36}
              gap={16}
              ariaLabel={t.postsLabel}
              paused={paused}
              className="py-2"
            />
          </div>
        ) : null}
        {showComments ? (
          <div className="reveal-up" style={revealStep(step++)}>
            <Marquee
              items={comments}
              getKey={(c) => c.id}
              renderItem={(c, { hidden }) => <FeedCommentCard comment={c} hidden={hidden} />}
              direction="right"
              speed={28}
              gap={16}
              ariaLabel={t.commentsLabel}
              paused={paused}
              className="py-2"
            />
          </div>
        ) : null}
        {showTours ? (
          <div className="reveal-up" style={revealStep(step++)}>
            <Marquee
              items={tours}
              getKey={(x) => x.id}
              renderItem={(x, { hidden }) => <FeedTourCard tour={x} hidden={hidden} />}
              direction="left"
              speed={44}
              gap={16}
              ariaLabel={t.toursLabel}
              paused={paused}
              className="py-2"
            />
          </div>
        ) : null}
      </div>
    </section>
  );
}
