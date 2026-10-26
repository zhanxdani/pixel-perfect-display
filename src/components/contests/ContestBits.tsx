import { Link } from "@tanstack/react-router";
import { Heart, Loader2 } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  count,
  formatDate,
  formatNumberIn,
  localePath,
  routeTo,
  useLang,
  useT,
  type SiteLang,
} from "@/i18n";
import { trackContestLike } from "@/lib/analytics";
import { useAuth } from "@/lib/auth";
import { contestErrorMessage, contestPhotoUrl, useToggleLike } from "@/lib/contests";
import { getImageUrl, getSrcSet } from "@/lib/images";
import { cn } from "@/lib/utils";
import type {
  ContestCard,
  ContestEntry,
  ContestEntryStatus,
  ContestStatus,
} from "@/types/contests";

/* ---------------- Words and time ---------------- */

export const CONTEST_UNITS = {
  participant: {
    ru: ["участник", "участника", "участников"],
    en: ["participant", "participants"],
    ky: "катышуучу",
  },
  day: { ru: ["день", "дня", "дней"], en: ["day", "days"], ky: "күн" },
  hour: { ru: ["час", "часа", "часов"], en: ["hour", "hours"], ky: "саат" },
  minute: { ru: ["минута", "минуты", "минут"], en: ["minute", "minutes"], ky: "мүнөт" },
} as const;

/** "3 дня", "5 hours", "12 минут" — what is left until a moment. */
export function formatLeft(lang: SiteLang, ms: number, lessThanMinute: string): string {
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 1) return lessThanMinute;
  if (minutes < 60) return count(lang, minutes, CONTEST_UNITS.minute);
  const hours = Math.floor(minutes / 60);
  if (hours < 48) return count(lang, hours, CONTEST_UNITS.hour);
  return count(lang, Math.floor(hours / 24), CONTEST_UNITS.day);
}

/** «5 октября» / "October 5" (Bishkek time), optionally with the time. */
export function formatBishkek(lang: SiteLang, iso: string, withTime = false): string {
  return formatDate(lang, new Date(iso), {
    day: "numeric",
    month: "long",
    ...(withTime ? { hour: "2-digit", minute: "2-digit" } : {}),
    timeZone: "Asia/Bishkek",
  });
}

/** The current time, updated every minute; null on the server and before the first render. */
export function useNow(): number | null {
  const [now, setNow] = useState<number | null>(null);
  useEffect(() => {
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

const ms = (iso: string | null) => (iso ? new Date(iso).getTime() : null);

/** «До конца голосования: 3 дня» and the like, by stage. */
export function useCountdownText(c: ContestCard): string | null {
  const lang = useLang();
  const t = useT().contests.countdown;
  const now = useNow();
  if (c.status === "cancelled") return t.cancelled;
  if (c.status === "finished") {
    return c.results_published_at
      ? t.finished.replace("{date}", formatBishkek(lang, c.results_published_at))
      : null;
  }
  if (c.status === "judging") {
    return c.results_due_at
      ? t.resultsDue.replace("{date}", formatBishkek(lang, c.results_due_at))
      : t.resultsSoon;
  }
  if (now === null) return null;
  const left = (iso: string | null) => formatLeft(lang, (ms(iso) ?? now) - now, t.lessThanMinute);
  if (c.status === "announced" && c.entries_open_at) {
    return t.entriesOpen.replace("{time}", left(c.entries_open_at));
  }
  if (c.status === "accepting" && c.entries_close_at && now < (ms(c.entries_close_at) ?? 0)) {
    return t.entriesClose.replace("{time}", left(c.entries_close_at));
  }
  if ((c.status === "accepting" || c.status === "voting") && c.voting_close_at) {
    return t.votingClose.replace("{time}", left(c.voting_close_at));
  }
  return null;
}

export function ContestCountdown({
  contest,
  className,
}: {
  contest: ContestCard;
  className?: string;
}) {
  const text = useCountdownText(contest);
  if (!text) return null;
  return <p className={className}>{text}</p>;
}

/* ---------------- Badges ---------------- */

// Solid fills: the badge sits on covers as well as on white.
const statusStyles: Record<ContestStatus, string> = {
  draft: "bg-muted text-muted-foreground",
  announced: "bg-muted text-muted-foreground",
  accepting: "bg-success text-primary-foreground",
  voting: "bg-primary text-primary-foreground",
  judging: "bg-warning text-primary-foreground",
  finished: "bg-info text-primary-foreground",
  cancelled: "bg-muted text-muted-foreground",
};

export function ContestStatusBadge({
  status,
  className,
}: {
  status: ContestStatus;
  className?: string;
}) {
  const t = useT().contests.status;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[13px] font-semibold",
        statusStyles[status],
        className,
      )}
    >
      {t[status]}
    </span>
  );
}

const entryStatusStyles: Record<ContestEntryStatus, string> = {
  pending: "bg-warning/15 text-warning",
  approved: "bg-success/12 text-success",
  rejected: "bg-destructive/10 text-destructive",
  disqualified: "bg-destructive/10 text-destructive",
  withdrawn: "bg-muted text-muted-foreground",
};

export function EntryStatusBadge({
  status,
  className,
}: {
  status: ContestEntryStatus;
  className?: string;
}) {
  const t = useT().contests.entryStatus;
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2.5 py-1 text-[13px] font-semibold",
        entryStatusStyles[status],
        className,
      )}
    >
      {t[status]}
    </span>
  );
}

/* ---------------- Pictures and people ---------------- */

/** A contest cover or entry photo, sized for where it is shown. */
export function ContestImage({
  url,
  alt,
  sizes,
  widths = [400, 800, 1600],
  eager = false,
  className,
}: {
  url: string | null;
  alt: string;
  sizes: string;
  widths?: readonly number[];
  eager?: boolean;
  className?: string;
}) {
  if (!url) return <span className={cn("block bg-muted", className)} aria-hidden />;
  const srcSet = getSrcSet(url, widths);
  return (
    <img
      src={getImageUrl(url, { width: widths[Math.min(1, widths.length - 1)]! })}
      {...(srcSet ? { srcSet } : {})}
      sizes={sizes}
      alt={alt}
      loading={eager ? "eager" : "lazy"}
      // The cover above the fold is the page's largest image: fetch it first.
      {...(eager ? { fetchPriority: "high" as const } : {})}
      decoding="async"
      className={cn("bg-muted object-cover", className)}
    />
  );
}

export const entryPhoto = (e: Pick<ContestEntry, "photo_url" | "photo_path">) => contestPhotoUrl(e);

function initials(name: string | null) {
  const parts = (name ?? "").split(/\s+/).filter(Boolean);
  return (
    parts
      .slice(0, 2)
      .map((p) => p[0]!.toUpperCase())
      .join("") || "?"
  );
}

export function AuthorAvatar({
  name,
  url,
  className,
}: {
  name: string | null;
  url: string | null;
  className?: string;
}) {
  return (
    <Avatar className={cn("h-8 w-8 border border-border", className)}>
      {url ? <AvatarImage src={url} alt="" className="object-cover" /> : null}
      <AvatarFallback className="bg-secondary text-[12px] font-semibold text-primary">
        {initials(name)}
      </AvatarFallback>
    </Avatar>
  );
}

export const instagramProfileUrl = (handle: string) =>
  `https://www.instagram.com/${encodeURIComponent(handle)}/`;

/** "@handle" linking to the Instagram profile (a new tab, no referrer trust). */
export function InstagramHandle({ handle, className }: { handle: string; className?: string }) {
  return (
    <a
      href={instagramProfileUrl(handle)}
      target="_blank"
      rel="noopener nofollow ugc"
      className={cn("truncate text-muted-foreground hover:text-primary hover:underline", className)}
    >
      @{handle}
    </a>
  );
}

/* ---------------- Signing in ---------------- */

/** Sign in / sign up links that come back to this page. */
export function AuthLinks({ className }: { className?: string }) {
  const lang = useLang();
  const t = useT().contests.action;
  const href =
    typeof window === "undefined" ? undefined : window.location.pathname + window.location.search;
  const search = href ? { redirect: href } : {};
  return (
    <div className={cn("flex flex-wrap gap-2", className)}>
      <Link
        to={routeTo(lang, "/login")}
        search={search}
        className="inline-flex h-11 items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
      >
        {t.login}
      </Link>
      <Link
        to={routeTo(lang, "/register")}
        search={search}
        className="inline-flex h-11 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
      >
        {t.register}
      </Link>
    </div>
  );
}

export function LoginPromptDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT().contests.loginPrompt;
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent className="max-w-[420px] rounded-[16px]">
        <DialogHeader className="text-left">
          <DialogTitle className="text-[20px]">{t.title}</DialogTitle>
          <DialogDescription className="text-[15px]">{t.text}</DialogDescription>
        </DialogHeader>
        <AuthLinks />
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Likes ---------------- */

/**
 * The heart. Changes at once; the server's answer replaces the guess, an
 * error puts it back and says why. Guests see the sign-in prompt; one's own
 * entry and closed voting show the count only.
 */
export function LikeButton({
  entry,
  votingOpen,
  size = "card",
  className,
}: {
  entry: Pick<ContestEntry, "id" | "liked_by_me" | "likes_count" | "is_mine">;
  votingOpen: boolean;
  size?: "card" | "large";
  className?: string;
}) {
  const lang = useLang();
  const t = useT().contests.gallery;
  const { user } = useAuth();
  const toggle = useToggleLike();
  const [state, setState] = useState({ liked: entry.liked_by_me, count: entry.likes_count });
  const [prompt, setPrompt] = useState(false);

  useEffect(() => {
    setState({ liked: entry.liked_by_me, count: entry.likes_count });
  }, [entry.liked_by_me, entry.likes_count]);

  const large = size === "large";
  const label = state.count === null ? t.like : t.likes.replace("{count}", String(state.count));
  const countText = state.count === null ? null : formatNumberIn(lang, state.count);

  if (entry.is_mine || !votingOpen) {
    if (countText === null) return null;
    return (
      <span
        className={cn(
          "inline-flex items-center gap-1.5 font-semibold text-muted-foreground",
          large ? "h-12 text-[16px]" : "text-[14px]",
          className,
        )}
      >
        <Heart className={large ? "h-5 w-5" : "h-4 w-4"} aria-hidden />
        <span aria-hidden>{countText}</span>
        <span className="sr-only">{label}</span>
      </span>
    );
  }

  const onClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (!user) {
      setPrompt(true);
      return;
    }
    if (toggle.isPending) return;
    const before = state;
    const liked = !state.liked;
    setState({ liked, count: state.count === null ? null : state.count + (liked ? 1 : -1) });
    toggle.mutate(entry.id, {
      onSuccess: (res) => {
        setState({ liked: res.liked, count: res.likes_count });
        trackContestLike(entry.id, res.liked);
      },
      onError: (err) => {
        setState(before);
        toast(contestErrorMessage(err, lang));
      },
    });
  };

  return (
    <>
      <button
        type="button"
        aria-pressed={state.liked}
        aria-label={label}
        onClick={onClick}
        className={cn(
          "inline-flex items-center justify-center gap-1.5 rounded-full font-semibold transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          large ? "h-12 px-5 text-[16px]" : "h-9 px-3 text-[14px]",
          state.liked
            ? "bg-destructive/10 text-destructive hover:bg-destructive/15"
            : "border border-border bg-card text-foreground hover:bg-secondary",
          className,
        )}
      >
        {toggle.isPending && large ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : (
          <Heart className={cn(large ? "h-5 w-5" : "h-4 w-4", state.liked && "fill-current")} />
        )}
        {countText}
      </button>
      <LoginPromptDialog open={prompt} onClose={() => setPrompt(false)} />
    </>
  );
}

/* ---------------- Links ---------------- */

export function useContestPaths() {
  const lang = useLang();
  return {
    list: localePath(lang, "/contests"),
    contest: (slug: string) => localePath(lang, `/contests/${slug}`),
    submit: (slug: string) => localePath(lang, `/contests/${slug}/submit`),
    entry: (slug: string, id: string) => localePath(lang, `/contests/${slug}/entries/${id}`),
  };
}

/** A white card like the rest of the site. */
export function Panel({ className, children }: { className?: string; children: ReactNode }) {
  return (
    <section
      className={cn(
        "rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] md:p-6",
        className,
      )}
    >
      {children}
    </section>
  );
}
