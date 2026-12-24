import { useState } from "react";
import { toast } from "sonner";
import { Tag, Thumb } from "@/components/admin/AdminUi";
import {
  button,
  Card,
  ConfirmDialog,
  EntryStatusTag,
  withToast,
} from "@/components/admin/contests/ContestAdminUi";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import staffTexts from "@/i18n/staffTexts";
import { formatDateTime } from "@/lib/admin";
import { contestPhotoUrl } from "@/lib/contests";
import {
  useAdminContestComments,
  useModerateComment,
  useResolveContestReport,
  type AdminContest,
} from "@/lib/contestsAdmin";
import { cn } from "@/lib/utils";
import type { ContestCommentAction, ContestCommentStatus } from "@/types/contests";

const t = staffTexts.admin.contests.comments;
const ct = staffTexts.admin.contests;

const commentTone: Record<ContestCommentStatus, "muted" | "warning" | "destructive"> = {
  published: "muted",
  pending: "warning",
  hidden: "destructive",
};

/** Reports (new first) and the comments to look at: hide, restore, delete. */
export function CommentsTab({ contest }: { contest: AdminContest }) {
  const data = useAdminContestComments(contest.id);
  const moderate = useModerateComment();
  const resolve = useResolveContestReport();
  const [toDelete, setToDelete] = useState<string | null>(null);

  const act = (id: string, action: Exclude<ContestCommentAction, "delete">) =>
    void withToast(moderate.mutateAsync({ id, action }), t.done[action]);

  const commentActions = (id: string, status: ContestCommentStatus) => (
    <>
      {status === "pending" ? (
        <button type="button" onClick={() => act(id, "approve")} className={button.outline}>
          {t.approve}
        </button>
      ) : null}
      {status !== "hidden" ? (
        <button type="button" onClick={() => act(id, "hide")} className={button.outline}>
          {t.hide}
        </button>
      ) : (
        <button type="button" onClick={() => act(id, "restore")} className={button.outline}>
          {t.restore}
        </button>
      )}
      <button
        type="button"
        onClick={() => setToDelete(id)}
        className={cn(button.ghost, "text-destructive hover:text-destructive")}
      >
        {t.delete}
      </button>
    </>
  );

  if (data.isPending) return <ListSkeleton count={2} thumb={false} />;
  if (data.isError) return <ErrorBlock onRetry={() => void data.refetch()} />;
  const { reports, comments } = data.data;

  return (
    <div className="flex flex-col gap-5">
      <Card title={t.reportsTitle}>
        {reports.length === 0 ? (
          <p className="text-[14px] text-muted-foreground">{t.reportsEmpty}</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {reports.map((r) => (
              <li
                key={r.id}
                className={cn(
                  "flex flex-col gap-2 rounded-[12px] border p-3",
                  r.status === "new" ? "border-destructive/30" : "border-border opacity-70",
                )}
              >
                <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                  <Tag tone={r.status === "new" ? "destructive" : "muted"}>
                    {r.status === "new"
                      ? t.reasons[r.reason]
                      : `${t.resolved}: ${t.reasons[r.reason]}`}
                  </Tag>
                  <span>{t.reportOn[r.target_type]}</span>
                  <span>{t.from.replace("{name}", r.reporter.name || ct.noName)}</span>
                  <span>{formatDateTime(r.created_at)}</span>
                </div>
                {r.comment ? (
                  <p className="text-[14px] italic text-foreground">«{r.comment}»</p>
                ) : null}
                {r.target_comment ? (
                  <div className="rounded-[10px] bg-muted/60 px-3 py-2 text-[14px]">
                    <p className="whitespace-pre-line text-foreground">{r.target_comment.text}</p>
                    <p className="mt-1 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                      {r.target_comment.author.name || ct.noName}
                      <Tag tone={commentTone[r.target_comment.status]}>
                        {ct.commentStatuses[r.target_comment.status]}
                      </Tag>
                      {r.entry ? t.onEntry.replace("{title}", r.entry.title || ct.untitled) : null}
                    </p>
                  </div>
                ) : r.entry ? (
                  <div className="flex items-center gap-3">
                    <Thumb url={contestPhotoUrl(r.entry)} />
                    <div className="text-[14px]">
                      <a
                        href={`/contests/${contest.slug}/entries/${r.entry.id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="font-semibold text-foreground hover:text-primary"
                      >
                        {r.entry.title || ct.untitled}
                      </a>
                      <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
                        {r.entry.author_name || ct.noName}
                        <EntryStatusTag status={r.entry.status} />
                      </p>
                    </div>
                  </div>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  {r.target_comment
                    ? commentActions(r.target_comment.id, r.target_comment.status)
                    : null}
                  {r.status === "new" ? (
                    <button
                      type="button"
                      onClick={() => void withToast(resolve.mutateAsync(r.id), t.resolved_done)}
                      className={button.ghost}
                    >
                      {t.resolve}
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card title={t.commentsTitle} hint={t.commentsHint}>
        {comments.length === 0 ? (
          <p className="text-[14px] text-muted-foreground">{t.commentsEmpty}</p>
        ) : (
          <ul className="flex flex-col divide-y divide-border">
            {comments.map((m) => (
              <li key={m.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0">
                <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
                  <span className="font-semibold text-foreground">
                    {m.author.name || ct.noName}
                  </span>
                  {m.author.email ? <span>{m.author.email}</span> : null}
                  <span>{formatDateTime(m.created_at)}</span>
                  <Tag tone={commentTone[m.status]}>{ct.commentStatuses[m.status]}</Tag>
                  {m.is_counted ? <Tag>{t.counted}</Tag> : null}
                  {m.reports_new > 0 ? (
                    <Tag tone="destructive">
                      {t.reportsNew.replace("{n}", String(m.reports_new))}
                    </Tag>
                  ) : null}
                </div>
                <p className="whitespace-pre-line text-[14px] text-foreground">{m.text}</p>
                <p className="text-[13px] text-muted-foreground">
                  {t.onEntry.replace("{title}", m.entry_title || ct.untitled)}
                </p>
                <div className="flex flex-wrap gap-2">{commentActions(m.id, m.status)}</div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ConfirmDialog
        open={!!toDelete}
        title={t.deleteTitle}
        text={t.deleteText}
        confirmLabel={t.delete}
        tone="destructive"
        onClose={() => setToDelete(null)}
        onConfirm={async () => {
          await moderate.mutateAsync({ id: toDelete!, action: "delete" });
          toast.success(t.done.delete);
        }}
      />
    </div>
  );
}
