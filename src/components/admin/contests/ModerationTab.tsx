import { AlertTriangle, Check, Loader2, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { button, Card } from "@/components/admin/contests/ContestAdminUi";
import { ReasonDialog } from "@/components/booking/ReasonDialog";
import { InstagramPost } from "@/components/contests/EntryPageView";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import staffTexts from "@/i18n/staffTexts";
import { formatDate } from "@/lib/admin";
import { contestErrorMessage, contestPhotoUrl } from "@/lib/contests";
import {
  formatBishkekDateTime,
  useAdminContestEntries,
  useModerateEntry,
  type AdminContest,
} from "@/lib/contestsAdmin";
import { cn } from "@/lib/utils";
import type { AdminContestEntry } from "@/types/contests";

const t = staffTexts.admin.contests.moderation;

const isTyping = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

/** Pending entries, oldest first: one at a time, A approves, R rejects. */
export function ModerationTab({ contest }: { contest: AdminContest }) {
  const entries = useAdminContestEntries(contest.id);
  const moderate = useModerateEntry();
  const queue = useMemo(
    () => (entries.data ?? []).filter((e) => e.status === "pending"),
    [entries.data],
  );
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [rejecting, setRejecting] = useState(false);
  const [rejectError, setRejectError] = useState<string | null>(null);

  // The chosen entry, or the first in the queue once it is gone.
  const current = queue.find((e) => e.id === currentId) ?? queue[0] ?? null;
  const index = current ? queue.indexOf(current) : -1;

  const advance = (done: AdminContestEntry) => {
    const next = queue[queue.indexOf(done) + 1] ?? null;
    setCurrentId(next?.id ?? null);
  };

  const approve = () => {
    if (!current || moderate.isPending) return;
    const entry = current;
    moderate.mutate(
      { id: entry.id, action: "approve" },
      {
        onSuccess: () => {
          toast.success(t.approved);
          advance(entry);
        },
        onError: (e) => toast.error(contestErrorMessage(e, "ru")),
      },
    );
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.altKey || e.ctrlKey || e.metaKey || isTyping(e.target) || rejecting) return;
      if (document.querySelector("[role=dialog], [role=alertdialog]")) return;
      // By key position, so the Russian layout works too.
      if (e.code === "KeyA") {
        e.preventDefault();
        approve();
      } else if (e.code === "KeyR" && current) {
        e.preventDefault();
        setRejectError(null);
        setRejecting(true);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  if (entries.isPending) return <ListSkeleton count={2} />;
  if (entries.isError) return <ErrorBlock onRetry={() => void entries.refetch()} />;
  if (!current) {
    return (
      <Card>
        <p className="py-6 text-center text-[15px] text-muted-foreground">{t.empty}</p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[14px] font-semibold text-foreground">
          {t.queue.replace("{n}", String(queue.length))} ·{" "}
          <span className="text-muted-foreground">
            {t.position.replace("{n}", String(index + 1)).replace("{total}", String(queue.length))}
          </span>
        </p>
        <p className="text-[13px] text-muted-foreground">{t.shortcuts}</p>
      </div>

      <EntryReview
        entry={current}
        busy={moderate.isPending}
        onApprove={approve}
        onReject={() => {
          setRejectError(null);
          setRejecting(true);
        }}
      />

      {queue.length > 1 ? (
        <div>
          <p className="mb-2 text-[13px] font-semibold text-muted-foreground">{t.next}</p>
          <ul className="flex gap-2 overflow-x-auto pb-1">
            {queue.map((e) => (
              <li key={e.id}>
                <button
                  type="button"
                  onClick={() => setCurrentId(e.id)}
                  aria-label={e.title || staffTexts.admin.contests.untitled}
                  aria-current={e.id === current.id}
                  className={cn(
                    "block h-16 w-16 overflow-hidden rounded-[10px] border-2 bg-muted",
                    e.id === current.id ? "border-primary" : "border-transparent",
                  )}
                >
                  <img
                    src={contestPhotoUrl(e) ?? ""}
                    alt=""
                    loading="lazy"
                    className="h-full w-full object-cover"
                  />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <ReasonDialog
        open={rejecting}
        title={t.rejectTitle}
        description={t.rejectText}
        reasons={t.rejectReasons}
        pending={moderate.isPending}
        error={rejectError}
        onCancel={() => setRejecting(false)}
        onSubmit={(reason) => {
          const entry = current;
          moderate.mutate(
            { id: entry.id, action: "reject", reason },
            {
              onSuccess: () => {
                setRejecting(false);
                toast.success(t.rejected);
                advance(entry);
              },
              onError: (e) => setRejectError(contestErrorMessage(e, "ru")),
            },
          );
        }}
      />
    </div>
  );
}

function EntryReview({
  entry: e,
  busy,
  onApprove,
  onReject,
}: {
  entry: AdminContestEntry;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  const handleNow = e.author.instagram_handle;
  const handleThen = e.instagram_handle_snapshot;
  const changed = !!handleThen && handleNow !== handleThen;
  const ig = (h: string | null) =>
    h ? (
      <a
        href={`https://www.instagram.com/${encodeURIComponent(h)}/`}
        target="_blank"
        rel="noopener nofollow ugc"
        className="font-semibold text-primary hover:underline"
      >
        @{h}
      </a>
    ) : (
      <span className="text-muted-foreground">{t.noInstagram}</span>
    );

  return (
    <article className="grid gap-4 rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] lg:p-5">
      <div className="flex items-center justify-center overflow-hidden rounded-[12px] bg-neutral-950">
        <img
          src={contestPhotoUrl(e) ?? ""}
          alt={e.title ?? ""}
          className="max-h-[70vh] w-auto max-w-full object-contain"
        />
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <div>
          <h2 className="text-[20px] font-bold leading-snug text-foreground">
            {e.title || staffTexts.admin.contests.untitled}
          </h2>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {t.sent.replace("{date}", formatBishkekDateTime(e.created_at))} ·{" "}
            {t.size
              .replace("{width}", String(e.photo_width))
              .replace("{height}", String(e.photo_height))}
            {e.location ? ` · ${t.location.replace("{name}", e.location.name)}` : ""}
          </p>
          <p
            className={cn(
              "mt-3 whitespace-pre-line text-[15px]",
              e.story ? "text-foreground" : "text-muted-foreground",
            )}
          >
            {e.story || t.noStory}
          </p>
        </div>

        <div className="rounded-[12px] border border-border p-3 text-[14px]">
          <p className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t.author}
          </p>
          <p className="mt-1 font-semibold text-foreground">
            {e.author.name || staffTexts.admin.contests.noName}
          </p>
          {e.author.email ? <p className="text-muted-foreground">{e.author.email}</p> : null}
          {e.author.account_created_at ? (
            <p className="text-muted-foreground">
              {t.account.replace("{date}", formatDate(e.author.account_created_at))}
            </p>
          ) : null}
          <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
            <dt className="text-muted-foreground">{t.profileInstagram}</dt>
            <dd>{ig(handleNow)}</dd>
            <dt className="text-muted-foreground">{t.snapshotInstagram}</dt>
            <dd>{ig(handleThen)}</dd>
          </dl>
          {changed ? (
            <p className="mt-2 flex items-start gap-1.5 text-[13px] text-warning">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              {t.instagramChanged}
            </p>
          ) : null}
        </div>

        <div>
          <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t.post}
          </p>
          {e.instagram_post_url ? (
            <InstagramPost url={e.instagram_post_url} entryId={e.id} track={false} />
          ) : (
            <p className="text-[14px] text-muted-foreground">{t.noPost}</p>
          )}
        </div>

        <div className="mt-auto flex flex-wrap gap-2">
          <button
            type="button"
            onClick={onApprove}
            disabled={busy}
            className={cn(button.success, "h-11 px-5")}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {t.approve}
            <kbd className="rounded bg-primary-foreground/20 px-1.5 text-[12px]">A</kbd>
          </button>
          <button
            type="button"
            onClick={onReject}
            disabled={busy}
            className={cn(button.outline, "h-11 px-5 text-destructive")}
          >
            <X className="h-4 w-4" />
            {t.reject}
            <kbd className="rounded bg-muted px-1.5 text-[12px] text-muted-foreground">R</kbd>
          </button>
        </div>
      </div>
    </article>
  );
}
