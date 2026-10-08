import { Link, useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Flag,
  Instagram,
  Link2,
  MapPin,
  Share2,
} from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { ContestComments } from "@/components/contests/ContestComments";
import {
  AuthorAvatar,
  ContestStatusBadge,
  InstagramHandle,
  LikeButton,
  LoginPromptDialog,
  Panel,
  entryPhoto,
} from "@/components/contests/ContestBits";
import { ContestReportDialog } from "@/components/contests/ContestReportDialog";
import { ErrorBlock } from "@/components/LoadingBlock";
import { Bone } from "@/components/Skeletons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { localePath, useLang, useT } from "@/i18n";
import { trackContestEntryView, trackContestInstagramEmbedOpen } from "@/lib/analytics";
import { useAuth } from "@/lib/auth";
import { useContestEntry, useContestPage } from "@/lib/contests";
import { getImageUrl } from "@/lib/images";
import type { ContestEntryPage, ContestSort } from "@/types/contests";

const SORTS: ContestSort[] = ["random", "popular", "new"];

/** ?sort=…&seed=… — the gallery order the user came from, for prev/next. */
export function parseEntrySearch(search: Record<string, unknown>): {
  sort?: ContestSort;
  seed?: number;
} {
  const sort = search["sort"];
  const seed = Number(search["seed"]);
  return {
    ...(SORTS.includes(sort as ContestSort) ? { sort: sort as ContestSort } : {}),
    ...(Number.isInteger(seed) && seed > 0 ? { seed } : {}),
  };
}

/** One entry (/contests/:slug/entries/:entryId). */
export function EntryPageView({
  slug,
  entryId,
  sort,
  seed,
  initial,
}: {
  slug: string;
  entryId: string;
  sort: ContestSort;
  seed: number;
  initial?: ContestEntryPage | null;
}) {
  const lang = useLang();
  const t = useT().contests;
  const navigate = useNavigate();
  const { user } = useAuth();
  const data = useContestEntry(entryId, lang, sort, seed, initial);
  const page = useContestPage(slug, lang);
  const [report, setReport] = useState(false);
  const [prompt, setPrompt] = useState(false);

  const entryPath = (id: string) => localePath(lang, `/contests/${slug}/entries/${id}`);
  const go = (id: string | null) => {
    if (!id) return;
    void navigate({
      href: `${entryPath(id)}?${new URLSearchParams({ sort, ...(seed ? { seed: String(seed) } : {}) })}`,
    });
  };

  const prev = data.data?.prev_id ?? null;
  const next = data.data?.next_id ?? null;

  useEffect(() => {
    if (data.data) trackContestEntryView(entryId);
  }, [data.data, entryId]);

  // Arrow keys move through the gallery (not while typing).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      if (e.key === "ArrowLeft" && prev) go(prev);
      if (e.key === "ArrowRight" && next) go(next);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [prev, next, sort, seed, lang, slug]);

  if (data.isPending) {
    return (
      <div className="container-page py-6 md:py-10">
        <Bone className="h-[60vh] w-full rounded-[16px]" />
      </div>
    );
  }
  if (data.isError) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void data.refetch()} />
      </div>
    );
  }
  if (!data.data) {
    return (
      <div className="container-page section-y">
        <h1 className="h2-display text-foreground">{t.entry.notFound}</h1>
        <p className="mt-4 text-[17px] text-muted-foreground">{t.entry.notFoundText}</p>
        <Link
          to={lang === "en" ? "/en/contests/$slug" : "/contests/$slug"}
          params={{ slug }}
          className="mt-8 inline-flex h-12 items-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {t.entry.back}
        </Link>
      </div>
    );
  }

  const { entry: e, contest: c } = data.data;
  const title = e.title || t.gallery.untitled;
  const photo = entryPhoto(e);
  const details = page.data?.contest;

  return (
    <div className="container-page py-6 md:py-10">
      <Link
        to={lang === "en" ? "/en/contests/$slug" : "/contests/$slug"}
        params={{ slug }}
        className="inline-flex min-h-10 items-center gap-1.5 text-[15px] font-semibold text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" />
        {c.title}
      </Link>

      {/* The photo */}
      <div className="relative mt-3 flex min-h-[40vh] items-center justify-center overflow-hidden rounded-[16px] bg-neutral-950">
        {photo ? (
          <img
            src={getImageUrl(photo, { width: 1600 })}
            alt={t.entry.photoAlt
              .replace("{title}", title)
              .replace("{author}", e.author.name ?? "")}
            className="max-h-[80vh] w-full object-contain"
          />
        ) : null}
        {prev ? (
          <button
            type="button"
            onClick={() => go(prev)}
            aria-label={t.entry.prev}
            className="absolute left-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-card/90 text-foreground shadow-md transition-colors duration-150 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        ) : null}
        {next ? (
          <button
            type="button"
            onClick={() => go(next)}
            aria-label={t.entry.next}
            className="absolute right-3 top-1/2 flex h-11 w-11 -translate-y-1/2 items-center justify-center rounded-full bg-card/90 text-foreground shadow-md transition-colors duration-150 hover:bg-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        ) : null}
      </div>

      {e.status !== "approved" ? (
        <p className="mt-4 rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[15px] text-foreground">
          {t.entry.pendingNote}
        </p>
      ) : null}

      <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
        <div className="flex min-w-0 flex-col gap-6">
          <div>
            <h1 className="h2-display text-foreground">{title}</h1>
            {e.story ? (
              <p className="mt-3 whitespace-pre-line text-[16px] text-foreground">{e.story}</p>
            ) : null}
            {e.location ? (
              <Link
                to={lang === "en" ? "/en/tours" : "/tours"}
                search={{ q: e.location.name }}
                className="mt-4 inline-flex min-h-10 items-center gap-1.5 rounded-full bg-secondary px-3.5 text-[14px] font-semibold text-primary transition-colors duration-150 hover:bg-secondary/70"
              >
                <MapPin className="h-4 w-4" />
                {e.location.name}
                <span className="font-normal text-muted-foreground">· {t.entry.toursHere}</span>
              </Link>
            ) : null}
          </div>

          {e.instagram_post_url ? (
            <InstagramPost url={e.instagram_post_url} entryId={e.id} />
          ) : null}

          <ContestComments
            entryId={e.id}
            contest={c}
            commentWeight={details?.comment_weight ?? 0}
            minLength={details?.min_comment_length ?? 0}
          />
        </div>

        <aside className="flex flex-col gap-4 lg:sticky lg:top-28">
          <Panel className="flex flex-col gap-4">
            <div className="flex items-center gap-3">
              <AuthorAvatar name={e.author.name} url={e.author.avatar_url} className="h-12 w-12" />
              <div className="min-w-0">
                <p className="text-[13px] text-muted-foreground">{t.entry.by}</p>
                <p className="truncate text-[17px] font-bold text-foreground">{e.author.name}</p>
                {e.instagram_handle ? (
                  <InstagramHandle handle={e.instagram_handle} className="block text-[15px]" />
                ) : null}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <LikeButton entry={e} votingOpen={c.voting_open} size="large" />
              <ShareMenu title={title} contestTitle={c.title} />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-[14px]">
              <ContestStatusBadge status={c.status} />
              {details?.voting_open && page.data?.me.likes_left != null ? (
                <span className="font-semibold text-primary">
                  {t.action.likesLeft.replace("{count}", String(page.data.me.likes_left))}
                </span>
              ) : null}
            </div>
            {!e.is_mine && e.status === "approved" ? (
              <button
                type="button"
                onClick={() => (user ? setReport(true) : setPrompt(true))}
                className="inline-flex min-h-10 w-fit items-center gap-1.5 text-[14px] font-semibold text-muted-foreground hover:text-destructive"
              >
                <Flag className="h-4 w-4" />
                {t.entry.report}
              </button>
            ) : null}
          </Panel>
        </aside>
      </div>

      <ContestReportDialog
        target={report ? { type: "entry", id: e.id } : null}
        onClose={() => setReport(false)}
      />
      <LoginPromptDialog open={prompt} onClose={() => setPrompt(false)} />
    </div>
  );
}

/* ---------------- Sharing ---------------- */

function ShareMenu({ title, contestTitle }: { title: string; contestTitle: string }) {
  const t = useT().contests.entry;
  const url = typeof window === "undefined" ? "" : window.location.href.split("?")[0]!;
  const text = `${title} — ${t.shareText.replace("{title}", contestTitle)}`;
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast(t.copied);
    } catch {
      window.prompt(t.copyLink, url);
    }
  };
  const item = "cursor-pointer rounded-[8px] px-2.5 py-2 text-[15px]";
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger className="inline-flex h-12 items-center justify-center gap-2 rounded-full border border-border bg-card px-5 text-[16px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
        <Share2 className="h-5 w-5" />
        {t.share}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56 rounded-[12px] p-1.5">
        <DropdownMenuItem onSelect={() => void copy()} className={item}>
          <Link2 className="h-4 w-4" />
          {t.copyLink}
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={item}>
          <a
            href={`https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(text)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Telegram
          </a>
        </DropdownMenuItem>
        <DropdownMenuItem asChild className={item}>
          <a
            href={`https://wa.me/?text=${encodeURIComponent(`${text} ${url}`)}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            WhatsApp
          </a>
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/* ---------------- Instagram ---------------- */

type InstagramWindow = Window & { instgrm?: { Embeds: { process: () => void } } };
let embedScript: Promise<void> | null = null;

/** Instagram's embed.js, once per page, only after someone asks for the post. */
function loadInstagramEmbed(): Promise<void> {
  if (!embedScript) {
    embedScript = new Promise((resolve, reject) => {
      const s = document.createElement("script");
      s.src = "https://www.instagram.com/embed.js";
      s.async = true;
      s.onload = () => resolve();
      s.onerror = () => {
        embedScript = null;
        reject(new Error("instagram embed"));
      };
      document.body.appendChild(s);
    });
  }
  return embedScript;
}

/** The official Instagram embed, loaded only after a click. The admin panel passes track={false}. */
export function InstagramPost({
  url,
  entryId,
  track = true,
}: {
  url: string;
  entryId: string;
  track?: boolean;
}) {
  const t = useT().contests.entry;
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    loadInstagramEmbed()
      .then(() => (window as InstagramWindow).instgrm?.Embeds.process())
      .catch(() => undefined);
  }, [open]);

  return (
    <Panel className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <a
          href={url}
          target="_blank"
          rel="noopener nofollow ugc"
          className="inline-flex min-h-10 items-center gap-1.5 text-[15px] font-semibold text-primary hover:underline"
        >
          <Instagram className="h-4 w-4" />
          {t.openInstagram}
          <ExternalLink className="h-3.5 w-3.5" />
        </a>
        {!open ? (
          <button
            type="button"
            onClick={() => {
              setOpen(true);
              if (track) trackContestInstagramEmbedOpen(entryId);
            }}
            className="inline-flex h-10 items-center rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
          >
            {t.showPost}
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="max-w-[540px]">
          <blockquote
            className="instagram-media"
            data-instgrm-permalink={url}
            data-instgrm-version="14"
            style={{ margin: 0, width: "100%", minWidth: 280 }}
          >
            <a href={url} target="_blank" rel="noopener nofollow ugc">
              {t.openInstagram}
            </a>
          </blockquote>
        </div>
      ) : null}
      <p className="text-[13px] text-muted-foreground">{t.loadedFrom}</p>
    </Panel>
  );
}
