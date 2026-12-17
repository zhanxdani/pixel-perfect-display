import { Flag, Pencil, Trash2 } from "lucide-react";
import { useMemo, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { FormAlert, SubmitButton } from "@/components/auth/AuthForm";
import { AuthLinks, AuthorAvatar, Panel } from "@/components/contests/ContestBits";
import { ContestReportDialog } from "@/components/contests/ContestReportDialog";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { formatDate, LOCALES, useLang, useT, type SiteLang } from "@/i18n";
import { trackContestComment } from "@/lib/analytics";
import { useAuth } from "@/lib/auth";
import {
  contestErrorMessage,
  useAddComment,
  useDeleteComment,
  useEditComment,
  useEntryComments,
} from "@/lib/contests";
import type { ContestCard, ContestComment } from "@/types/contests";

const MAX = 1000;
const textareaClass =
  "w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";

/** Kyrgyz «… мурун» (browsers have no Kyrgyz data for Intl.RelativeTimeFormat). */
const KY_AGO = { second: "секунд", minute: "мүнөт", hour: "саат", day: "күн" } as const;
function kyAgo(value: number, unit: keyof typeof KY_AGO) {
  if (value >= 0) return "азыр";
  if (unit === "day" && value === -1) return "кечээ";
  return `${-value} ${KY_AGO[unit]} мурун`;
}

/** «5 минут назад» / "5 minutes ago" / «5 мүнөт мурун». */
function timeAgo(lang: SiteLang, iso: string) {
  const rtf = new Intl.RelativeTimeFormat(LOCALES[lang], { numeric: "auto" });
  const ago = (value: number, unit: keyof typeof KY_AGO) =>
    lang === "ky" ? kyAgo(value, unit) : rtf.format(value, unit);
  const s = (new Date(iso).getTime() - Date.now()) / 1000;
  const a = Math.abs(s);
  if (a < 60) return ago(Math.round(s), "second");
  if (a < 3600) return ago(Math.round(s / 60), "minute");
  if (a < 86400) return ago(Math.round(s / 3600), "hour");
  if (a < 30 * 86400) return ago(Math.round(s / 86400), "day");
  return formatDate(lang, new Date(iso), {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Asia/Bishkek",
  });
}

/** Comments of an entry: the list, the form, own edits and reports. */
export function ContestComments({
  entryId,
  contest,
  commentWeight,
  minLength,
}: {
  entryId: string;
  contest: Pick<ContestCard, "status"> & { comments_enabled: boolean };
  commentWeight: number;
  minLength: number;
}) {
  const lang = useLang();
  const t = useT().contests.comments;
  const { user } = useAuth();
  const comments = useEntryComments(entryId);
  const add = useAddComment(entryId);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [reportId, setReportId] = useState<string | null>(null);
  const list = useMemo(
    () => comments.data?.pages.flatMap((p) => p?.comments ?? []) ?? [],
    [comments.data],
  );
  const total = comments.data?.pages[0]?.total ?? 0;
  const open =
    contest.comments_enabled &&
    ["accepting", "voting", "judging", "finished"].includes(contest.status);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const value = text.trim();
    if (!value) return;
    add.mutate(value, {
      onSuccess: () => {
        setText("");
        trackContestComment(entryId);
      },
      onError: (err) => setError(contestErrorMessage(err, lang)),
    });
  };

  return (
    <Panel>
      <h2 className="h3-display text-foreground">
        {t.title}
        {total > 0 ? <span className="ml-2 text-muted-foreground">{total}</span> : null}
      </h2>

      {open ? (
        user ? (
          <form onSubmit={onSubmit} noValidate className="mt-4 flex flex-col gap-2">
            <label htmlFor="contest-comment" className="sr-only">
              {t.label}
            </label>
            <textarea
              id="contest-comment"
              rows={3}
              maxLength={MAX}
              value={text}
              placeholder={t.placeholder}
              onChange={(e) => setText(e.target.value)}
              className={textareaClass}
            />
            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted-foreground">
              <span>{commentWeight > 0 ? t.counted.replace("{n}", String(minLength)) : null}</span>
              <span aria-live="polite">
                {text.length}/{MAX}
              </span>
            </div>
            {error ? <FormAlert>{error}</FormAlert> : null}
            <SubmitButton
              loading={add.isPending}
              disabled={!text.trim() || add.isPending}
              className="sm:w-auto sm:self-end sm:px-6"
            >
              {t.submit}
            </SubmitButton>
          </form>
        ) : (
          <div className="mt-4 flex flex-col gap-3">
            <p className="text-[15px] text-muted-foreground">{t.login}</p>
            <AuthLinks />
          </div>
        )
      ) : (
        <p className="mt-3 text-[15px] text-muted-foreground">{t.closed}</p>
      )}

      <div className="mt-6">
        {comments.isPending ? (
          <ListSkeleton count={2} thumb={false} />
        ) : comments.isError ? (
          <ErrorBlock onRetry={() => void comments.refetch()} />
        ) : list.length === 0 ? (
          <p className="text-[15px] text-muted-foreground">{t.empty}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {list.map((m) => (
              <CommentItem
                key={m.id}
                comment={m}
                entryId={entryId}
                canReport={!!user && !m.is_mine && m.status === "published"}
                onReport={() => setReportId(m.id)}
              />
            ))}
          </ul>
        )}
        {comments.hasNextPage ? (
          <button
            type="button"
            onClick={() => void comments.fetchNextPage()}
            disabled={comments.isFetchingNextPage}
            className="mt-4 inline-flex h-11 items-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
          >
            {t.more}
          </button>
        ) : null}
      </div>

      <ContestReportDialog
        target={reportId ? { type: "comment", id: reportId } : null}
        onClose={() => setReportId(null)}
      />
    </Panel>
  );
}

function CommentItem({
  comment: m,
  entryId,
  canReport,
  onReport,
}: {
  comment: ContestComment;
  entryId: string;
  canReport: boolean;
  onReport: () => void;
}) {
  const lang = useLang();
  const t = useT().contests.comments;
  const edit = useEditComment(entryId);
  const remove = useDeleteComment(entryId);
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState(m.text);
  const [confirm, setConfirm] = useState(false);

  const save = (e: FormEvent) => {
    e.preventDefault();
    edit.mutate(
      { id: m.id, text: text.trim() },
      {
        onSuccess: () => setEditing(false),
        onError: (err) => toast(contestErrorMessage(err, lang)),
      },
    );
  };

  return (
    <li className="flex gap-3 py-4 first:pt-0">
      <AuthorAvatar name={m.author.name} url={m.author.avatar_url} className="h-9 w-9" />
      <div className="min-w-0 flex-1">
        <p className="flex flex-wrap items-baseline gap-x-2 text-[14px]">
          <span className="font-semibold text-foreground">{m.author.name}</span>
          <time dateTime={m.created_at} className="text-muted-foreground">
            {timeAgo(lang, m.created_at)}
          </time>
          {m.edited_at ? <span className="text-muted-foreground">· {t.edited}</span> : null}
          {m.status !== "published" ? (
            <span className="rounded-full bg-warning/15 px-2 py-0.5 text-[12px] font-semibold text-warning">
              {t.pending}
            </span>
          ) : null}
        </p>
        {editing ? (
          <form onSubmit={save} className="mt-2 flex flex-col gap-2">
            <textarea
              rows={3}
              maxLength={MAX}
              value={text}
              onChange={(e) => setText(e.target.value)}
              aria-label={t.label}
              className={textareaClass}
            />
            <div className="flex gap-2">
              <SubmitButton
                loading={edit.isPending}
                disabled={!text.trim()}
                className="h-10 w-auto px-4"
              >
                {t.save}
              </SubmitButton>
              <button
                type="button"
                onClick={() => {
                  setEditing(false);
                  setText(m.text);
                }}
                className="inline-flex h-10 items-center rounded-[12px] border border-border px-4 text-[15px] font-semibold text-foreground hover:bg-secondary"
              >
                {t.cancel}
              </button>
            </div>
          </form>
        ) : (
          <p className="mt-1 whitespace-pre-line break-words text-[15px] text-foreground">
            {m.text}
          </p>
        )}
        {!editing && (m.can_edit || canReport) ? (
          <div className="mt-1 flex flex-wrap gap-3">
            {m.can_edit ? (
              <>
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="inline-flex min-h-9 items-center gap-1 text-[13px] font-semibold text-muted-foreground hover:text-primary"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  {t.edit}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirm(true)}
                  className="inline-flex min-h-9 items-center gap-1 text-[13px] font-semibold text-muted-foreground hover:text-destructive"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  {t.delete}
                </button>
              </>
            ) : null}
            {canReport ? (
              <button
                type="button"
                onClick={onReport}
                aria-label={t.report}
                className="inline-flex min-h-9 items-center gap-1 text-[13px] font-semibold text-muted-foreground hover:text-destructive"
              >
                <Flag className="h-3.5 w-3.5" />
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
      <AlertDialog open={confirm} onOpenChange={setConfirm}>
        <AlertDialogContent className="rounded-[16px]">
          <AlertDialogHeader>
            <AlertDialogTitle>{t.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.deleteText}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="rounded-[12px]">{t.cancel}</AlertDialogCancel>
            <AlertDialogAction
              className="rounded-[12px] bg-destructive text-destructive-foreground hover:bg-destructive/90"
              onClick={() =>
                remove.mutate(m.id, { onError: (err) => toast(contestErrorMessage(err, lang)) })
              }
            >
              {t.delete}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </li>
  );
}
