import { ArrowDown, ArrowUp, MoreHorizontal, Pin } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import {
  FilterBar,
  SelectField,
  TableMessage,
  Tag,
  Thumb,
  table,
} from "@/components/admin/AdminUi";
import {
  ConfirmDialog,
  EntryStatusTag,
  inputClass,
  withToast,
} from "@/components/admin/contests/ContestAdminUi";
import { ReasonDialog } from "@/components/booking/ReasonDialog";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TableSkeleton } from "@/components/Skeletons";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import staffTexts from "@/i18n/staffTexts";
import { contestErrorMessage, contestPhotoUrl } from "@/lib/contests";
import {
  useAdminContestEntries,
  useAnnulVotes,
  useModerateEntry,
  useRestoreVotes,
  useSetJuryScore,
  type AdminContest,
} from "@/lib/contestsAdmin";
import { useAuth } from "@/lib/auth";
import { isAdminProfile } from "@/lib/staff";
import { cn } from "@/lib/utils";
import type { AdminContestEntry, ContestEntryStatus } from "@/types/contests";

const t = staffTexts.admin.contests.entries;
const ct = staffTexts.admin.contests;

type SortKey = "created_at" | "likes_count" | "counted_comments_count" | "jury_score" | "score";
const STATUSES: ContestEntryStatus[] = [
  "approved",
  "pending",
  "rejected",
  "disqualified",
  "withdrawn",
];

const value = (e: AdminContestEntry, k: SortKey) =>
  k === "created_at" ? Date.parse(e.created_at) : (e[k] ?? -1);

/** Every entry: counters, the jury score inline, pin, disqualify, restore, annul likes. */
export function EntriesTab({ contest }: { contest: AdminContest }) {
  // Pinning is curation: admins only (docs/moderators.md).
  const canPin = isAdminProfile(useAuth().profile);
  const entries = useAdminContestEntries(contest.id);
  const moderate = useModerateEntry();
  const annul = useAnnulVotes();
  const restoreVotes = useRestoreVotes();
  const [status, setStatus] = useState<ContestEntryStatus | undefined>(undefined);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: "score", desc: true });
  const [disqualify, setDisqualify] = useState<AdminContestEntry | null>(null);
  const [dqError, setDqError] = useState<string | null>(null);
  const [annulFor, setAnnulFor] = useState<AdminContestEntry | null>(null);

  const rows = useMemo(() => {
    const list = (entries.data ?? []).filter((e) => !status || e.status === status);
    return [...list].sort((a, b) => {
      const d = value(a, sort.key) - value(b, sort.key);
      return sort.desc ? -d : d;
    });
  }, [entries.data, status, sort]);

  const header = (key: SortKey, label: string) => (
    <th
      className={cn(table.th, "text-right")}
      aria-sort={sort.key === key ? (sort.desc ? "descending" : "ascending") : "none"}
    >
      <button
        type="button"
        onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : true }))}
        className="inline-flex items-center gap-1 uppercase hover:text-foreground"
      >
        {label}
        {sort.key === key ? (
          sort.desc ? (
            <ArrowDown className="h-3 w-3" />
          ) : (
            <ArrowUp className="h-3 w-3" />
          )
        ) : null}
      </button>
    </th>
  );

  const act = (e: AdminContestEntry, action: "pin" | "unpin" | "restore" | "approve") =>
    void withToast(
      moderate.mutateAsync({ id: e.id, action }),
      action === "pin"
        ? t.pinned_done
        : action === "unpin"
          ? t.unpinned_done
          : action === "approve"
            ? ct.moderation.approved
            : t.restored,
    );

  return (
    <div>
      <FilterBar>
        <SelectField
          label={ct.statusLabel}
          value={status}
          onChange={setStatus}
          allLabel={t.filterAll}
          options={STATUSES.map((s) => ({ value: s, label: ct.entryStatuses[s] }))}
          className="w-full sm:w-60"
        />
      </FilterBar>

      {entries.isPending ? (
        <TableSkeleton />
      ) : entries.isError ? (
        <ErrorBlock onRetry={() => void entries.refetch()} />
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <thead>
              <tr>
                <th className={table.th}>{t.columns.photo}</th>
                <th className={table.th}>{t.columns.entry}</th>
                <th className={table.th}>{t.columns.status}</th>
                {header("likes_count", t.columns.likes)}
                {header("counted_comments_count", t.columns.comments)}
                {header("jury_score", t.columns.jury)}
                {header("score", t.columns.score)}
                <th className={cn(table.th, "text-right")}>{t.columns.place}</th>
                <th className={table.th}>
                  <span className="sr-only">{t.actions}</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <TableMessage colSpan={9}>{t.empty}</TableMessage>
              ) : (
                rows.map((e) => (
                  <tr key={e.id} className={table.row}>
                    <td className={table.td}>
                      <Thumb url={contestPhotoUrl(e)} />
                    </td>
                    <td className={table.td}>
                      <div className="min-w-[180px] max-w-[280px]">
                        <p className="line-clamp-2 font-semibold text-foreground">
                          {e.title || ct.untitled}
                        </p>
                        <p className="truncate text-[13px] text-muted-foreground">
                          {e.author.name || ct.noName}
                          {e.instagram_handle_snapshot ? ` · @${e.instagram_handle_snapshot}` : ""}
                        </p>
                      </div>
                    </td>
                    <td className={table.td}>
                      <div className="flex flex-col items-start gap-1">
                        <EntryStatusTag status={e.status} />
                        {e.is_pinned ? (
                          <Tag>
                            <Pin className="mr-1 h-3 w-3" />
                            {t.pinned}
                          </Tag>
                        ) : null}
                      </div>
                    </td>
                    <td className={cn(table.td, "text-right tabular-nums")}>
                      <p className="font-semibold">{e.likes_count}</p>
                      {e.annulled_votes > 0 ? (
                        <p className="text-[12px] text-destructive">
                          {t.annulled.replace("{n}", String(e.annulled_votes))}
                        </p>
                      ) : null}
                    </td>
                    <td className={cn(table.td, "text-right tabular-nums")}>
                      {e.counted_comments_count}
                    </td>
                    <td className={cn(table.td, "text-right")}>
                      <JuryInput entry={e} />
                    </td>
                    <td className={cn(table.td, "text-right font-semibold tabular-nums")}>
                      {formatScore(e.score)}
                    </td>
                    <td className={cn(table.td, "whitespace-nowrap text-right")}>
                      {e.place ? (
                        <Tag tone="warning">
                          {staffTexts.admin.contests.results.placeN.replace("{n}", String(e.place))}
                        </Tag>
                      ) : e.is_audience_award ? (
                        <Tag>{t.audience}</Tag>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className={cn(table.td, "text-right")}>
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          aria-label={`${t.actions}: ${e.title || ct.untitled}`}
                          className="inline-flex h-11 lg:h-9 w-11 lg:w-9 items-center justify-center rounded-[8px] text-muted-foreground hover:bg-secondary hover:text-foreground"
                        >
                          <MoreHorizontal className="h-4 w-4" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="min-w-[220px]">
                          {e.status === "approved" && canPin ? (
                            <DropdownMenuItem
                              onSelect={() => act(e, e.is_pinned ? "unpin" : "pin")}
                            >
                              {e.is_pinned ? t.unpin : t.pin}
                            </DropdownMenuItem>
                          ) : null}
                          {e.status === "pending" ? (
                            <DropdownMenuItem onSelect={() => act(e, "approve")}>
                              {t.approve}
                            </DropdownMenuItem>
                          ) : null}
                          {e.status === "rejected" || e.status === "disqualified" ? (
                            <DropdownMenuItem onSelect={() => act(e, "restore")}>
                              {t.restore}
                            </DropdownMenuItem>
                          ) : null}
                          {e.status === "pending" || e.status === "approved" ? (
                            <DropdownMenuItem
                              onSelect={() => {
                                setDqError(null);
                                setDisqualify(e);
                              }}
                              className="text-destructive focus:text-destructive"
                            >
                              {t.disqualify}
                            </DropdownMenuItem>
                          ) : null}
                          <DropdownMenuSeparator />
                          {e.likes_count > 0 ? (
                            <DropdownMenuItem onSelect={() => setAnnulFor(e)}>
                              {t.annul}
                            </DropdownMenuItem>
                          ) : null}
                          {e.annulled_votes > 0 ? (
                            <DropdownMenuItem
                              onSelect={() =>
                                void withToast(
                                  restoreVotes.mutateAsync({
                                    contestId: contest.id,
                                    entryId: e.id,
                                  }),
                                  (n) => t.restoredVotes.replace("{n}", String(n)),
                                )
                              }
                            >
                              {t.restoreVotes}
                            </DropdownMenuItem>
                          ) : null}
                          {e.status === "approved" ? (
                            <DropdownMenuItem asChild>
                              <a
                                href={`/contests/${contest.slug}/entries/${e.id}`}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {t.openSite}
                              </a>
                            </DropdownMenuItem>
                          ) : null}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}

      <ReasonDialog
        open={!!disqualify}
        title={t.disqualifyTitle}
        description={t.disqualifyText}
        reasons={t.disqualifyReasons}
        pending={moderate.isPending}
        error={dqError}
        onCancel={() => setDisqualify(null)}
        onSubmit={(reason) =>
          disqualify &&
          moderate.mutate(
            { id: disqualify.id, action: "disqualify", reason },
            {
              onSuccess: () => {
                setDisqualify(null);
                toast.success(t.disqualified);
              },
              onError: (err) => setDqError(contestErrorMessage(err, "ru")),
            },
          )
        }
      />
      <ConfirmDialog
        open={!!annulFor}
        title={t.annulTitle}
        text={t.annulText.replace("{title}", annulFor?.title || ct.untitled)}
        confirmLabel={t.annul}
        tone="destructive"
        reasonLabel={ct.votes.annulReason}
        reasonDefault={ct.votes.annulReasonDefault}
        onClose={() => setAnnulFor(null)}
        onConfirm={async (reason) => {
          const n = await annul.mutateAsync({
            contestId: contest.id,
            entryId: annulFor!.id,
            reason,
          });
          toast.success(t.annulled_done.replace("{n}", String(n)));
        }}
      />
    </div>
  );
}

export const formatScore = (n: number | null) =>
  n === null ? "—" : String(Math.round(n * 100) / 100);

/** The jury score: saved on Enter or when the field loses focus. */
function JuryInput({ entry: e }: { entry: AdminContestEntry }) {
  const save = useSetJuryScore();
  const initial = e.jury_score === null ? "" : String(e.jury_score);
  const [text, setText] = useState(initial);
  const [invalid, setInvalid] = useState(false);
  useEffect(() => setText(initial), [initial]);

  const commit = () => {
    const raw = text.trim().replace(",", ".");
    if (raw === initial) return;
    const score = raw === "" ? null : Number(raw);
    if (score !== null && (!Number.isFinite(score) || score < 0 || score > 10)) {
      setInvalid(true);
      toast.error(t.juryInvalid);
      return;
    }
    setInvalid(false);
    save.mutate(
      { id: e.id, score },
      {
        onSuccess: () => toast.success(t.jurySaved),
        onError: (err) => {
          toast.error(contestErrorMessage(err, "ru"));
          setText(initial);
        },
      },
    );
  };

  return (
    <input
      inputMode="decimal"
      value={text}
      onChange={(ev) => {
        setText(ev.target.value);
        setInvalid(false);
      }}
      onBlur={commit}
      onKeyDown={(ev) => {
        if (ev.key === "Enter") (ev.target as HTMLInputElement).blur();
      }}
      disabled={e.status !== "approved" || save.isPending}
      aria-invalid={invalid}
      aria-label={t.juryLabel.replace("{title}", e.title || ct.untitled)}
      placeholder="—"
      className={cn(inputClass, "h-9 w-16 px-2 text-right tabular-nums")}
    />
  );
}
