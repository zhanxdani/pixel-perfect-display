import { Link, useNavigate, useRouterState } from "@tanstack/react-router";
import { ThumbsUp } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { accountPath } from "@/components/account/paths";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import type { TripTour } from "@/components/social/CreateTripSheet";
import { WishMatchSheet } from "@/components/social/WishMatchSheet";
import { formatNumberIn, routeTo, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { useFeatured } from "@/lib/featured";
import { likeErrorMessage, useTourLike } from "@/lib/likes";
import { canGoTogether, fetchWishMatches, useSocialCounts, type Person } from "@/lib/social";
import { cn } from "@/lib/utils";

/** The one-time hint «Это попадёт в «Хочу поехать»…» was shown to this person. */
const hintKey = (uid: string) => `tourricon:wish-hint:${uid}`;
function hintShown(uid: string) {
  try {
    return window.localStorage.getItem(hintKey(uid)) === "1";
  } catch {
    return false;
  }
}
function markHint(uid: string) {
  try {
    window.localStorage.setItem(hintKey(uid), "1");
  } catch {
    // Storage blocked: the hint may show again.
  }
}

/**
 * 👍 on the tour page (docs/top-picks.md, «👍 и Популярное»): a signed-in
 * person marks the tour, a second tap takes it back. A guest is asked to sign
 * in and comes back here. The organizer sees the count of their own tour.
 */
export function LikeButton({
  tourId,
  tour,
  className,
}: {
  tourId: string;
  /** For «Собрать поездку» after a match (docs/social.md). */
  tour?: TripTour;
  className?: string;
}) {
  const lang = useLang();
  const dict = useT();
  const t = dict.likes;
  const { user, profile } = useAuth();
  const navigate = useNavigate();
  const social = useSocialCounts().data;
  const [matched, setMatched] = useState<Person[]>([]);
  // A guest's tap: the sign-in dialog by the button (not a toast at the top of
  // the screen, far from where they tapped); «Войти» brings them back here.
  const [guestOpen, setGuestOpen] = useState(false);
  const here = useRouterState({ select: (s) => s.location.href });
  // The cards' count first (no wait), then the tour's own state.
  const known = useFeatured().likes.get(tourId) ?? 0;
  const { state, toggle } = useTourLike(tourId);
  const likes = state.data?.likes ?? known;
  const liked = !!user && !!state.data?.liked;
  const own = !!user && !!state.data?.own;

  const onClick = () => {
    if (!user) {
      setGuestOpen(true);
      return;
    }
    if (own) {
      toast(t.own);
      return;
    }
    const on = !liked;
    toggle.mutate(on, {
      onError: (e) => toast.error(likeErrorMessage(e, dict)),
      onSuccess: () => {
        // 👍 feeds «Хочу поехать» on the traveller profile (docs/social.md).
        if (!on || !social) return;
        const s = dict.social.like;
        const profilePath = profile?.username
          ? routeTo(lang, "/u/$username").replace("$username", profile.username)
          : accountPath(lang, "friends");
        if (!social.onboarded && !hintShown(user.id)) {
          markHint(user.id);
          toast(s.hint, {
            action: { label: s.configure, onClick: () => void navigate({ to: profilePath }) },
          });
        } else {
          toast(s.added, {
            action: { label: s.profile, onClick: () => void navigate({ to: profilePath }) },
          });
        }
        if (tour && social.friends > 0) {
          void fetchWishMatches(tourId).then((friends) => {
            if (friends.length) setMatched(friends);
          });
        }
      },
    });
  };

  const button = (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={liked}
      aria-label={`${liked ? t.unlike : t.like}. ${t.count.replace("{n}", formatNumberIn(lang, likes))}`}
      title={own ? t.own : liked ? t.unlike : t.like}
      data-testid="like-button"
      className={cn(
        // Stands out before it is pressed too: brand tint, not a plain white pill
        // like «Показать все фото». Pressed: solid brand colour, filled thumb.
        "press inline-flex h-10 items-center gap-2 rounded-full border px-4 text-[15px] font-semibold",
        liked
          ? "border-primary bg-primary text-primary-foreground hover:bg-primary/90"
          : "border-primary/45 bg-primary/15 text-primary hover:bg-primary/25",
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
  // Outside the button: clicks in the sheet must not toggle the 👍.
  return (
    <>
      {button}
      <Dialog open={guestOpen} onOpenChange={setGuestOpen}>
        <DialogContent className="max-w-[420px] rounded-[16px]">
          <DialogHeader className="text-left">
            <DialogTitle className="text-[20px] leading-snug">{t.signInTitle}</DialogTitle>
            <DialogDescription className="text-[15px]">{t.signInText}</DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex flex-col gap-3">
            <Link
              to={routeTo(lang, "/login")}
              search={{ redirect: here }}
              className="press inline-flex h-12 items-center justify-center rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 active:bg-primary/85"
            >
              {t.signIn}
            </Link>
            <Link
              to={routeTo(lang, "/register")}
              search={{ redirect: here }}
              className="press inline-flex h-12 items-center justify-center rounded-[12px] border border-border bg-card px-6 text-[15px] font-semibold text-foreground hover:bg-secondary active:bg-secondary"
            >
              {t.register}
            </Link>
          </div>
        </DialogContent>
      </Dialog>
      {matched.length && tour && canGoTogether(tour) ? (
        <WishMatchSheet friends={matched} tour={tour} onClose={() => setMatched([])} />
      ) : null}
    </>
  );
}
