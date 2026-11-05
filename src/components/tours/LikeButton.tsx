import { useNavigate, useRouterState } from "@tanstack/react-router";
import { ThumbsUp } from "lucide-react";
import { toast } from "sonner";
import { formatNumberIn, routeTo, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { useFeatured } from "@/lib/featured";
import { likeErrorMessage, useTourLike } from "@/lib/likes";
import { cn } from "@/lib/utils";

/**
 * 👍 on the tour page (docs/top-picks.md, «👍 и Популярное»): a signed-in
 * person marks the tour, a second tap takes it back. A guest is asked to sign
 * in and comes back here. The organizer sees the count of their own tour.
 */
export function LikeButton({ tourId, className }: { tourId: string; className?: string }) {
  const lang = useLang();
  const dict = useT();
  const t = dict.likes;
  const { user } = useAuth();
  const navigate = useNavigate();
  const here = useRouterState({ select: (s) => s.location.href });
  // The cards' count first (no wait), then the tour's own state.
  const known = useFeatured().likes.get(tourId) ?? 0;
  const { state, toggle } = useTourLike(tourId);
  const likes = state.data?.likes ?? known;
  const liked = !!user && !!state.data?.liked;
  const own = !!user && !!state.data?.own;

  const onClick = () => {
    if (!user) {
      toast(t.signInTitle, {
        description: t.signInText,
        action: {
          label: t.signIn,
          onClick: () => void navigate({ to: routeTo(lang, "/login"), search: { redirect: here } }),
        },
      });
      return;
    }
    if (own) {
      toast(t.own);
      return;
    }
    toggle.mutate(!liked, { onError: (e) => toast.error(likeErrorMessage(e, dict)) });
  };

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={liked}
      aria-label={`${liked ? t.unlike : t.like}. ${t.count.replace("{n}", formatNumberIn(lang, likes))}`}
      title={own ? t.own : liked ? t.unlike : t.like}
      data-testid="like-button"
      className={cn(
        "inline-flex h-10 items-center gap-2 rounded-full border px-4 text-[15px] font-semibold transition-colors duration-150",
        liked
          ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
          : "border-border bg-card text-foreground hover:bg-secondary",
        className,
      )}
    >
      <ThumbsUp className={cn("h-4 w-4", liked && "fill-current")} aria-hidden />
      <span>{t.label}</span>
      {likes > 0 ? (
        <span className="tabular-nums" data-testid="like-count">
          {formatNumberIn(lang, likes)}
        </span>
      ) : null}
    </button>
  );
}
