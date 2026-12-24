import { AlertTriangle, ExternalLink, Loader2, ShieldCheck } from "lucide-react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Tag } from "@/components/admin/AdminUi";
import {
  button,
  Card,
  ConfirmDialog,
  Field,
  inputClass,
  textareaClass,
  withToast,
} from "@/components/admin/contests/ContestAdminUi";
import { FormAlert } from "@/components/auth/AuthForm";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import staffTexts from "@/i18n/staffTexts";
import { formatDate } from "@/lib/admin";
import { contestErrorMessage } from "@/lib/contests";
import {
  formatBishkekDateTime,
  fromBishkekInput,
  toBishkekInput,
  useAdminContestEntries,
  useAdminContestSuspicious,
  useAdminContestVoters,
  useAnnulVotes,
  useBanFromContests,
  useRestoreVotes,
  type AdminContest,
} from "@/lib/contestsAdmin";
import type { AdminContestVoter } from "@/types/contests";

const t = staffTexts.admin.contests.votes;
const ct = staffTexts.admin.contests;

/** The anti-fraud report as readable cards, voters, annulling and bans. */
export function VotesTab({ contest }: { contest: AdminContest }) {
  const report = useAdminContestSuspicious(contest.id);
  const entries = useAdminContestEntries(contest.id);
  const annul = useAnnulVotes();
  const [annulEntry, setAnnulEntry] = useState<{ id: string; title: string } | null>(null);

  const title = (id: string) => entries.data?.find((e) => e.id === id)?.title || ct.untitled;
  const entryLink = (id: string) => `/contests/${contest.slug}/entries/${id}`;

  if (report.isPending) return <ListSkeleton count={2} thumb={false} />;
  if (report.isError) return <ErrorBlock onRetry={() => void report.refetch()} />;
  const r = report.data;
  const empty =
    r.young_voters.length + r.bursts.length + r.fast_voters.length + r.clusters.length === 0;

  return (
    <div className="flex flex-col gap-5">
      <Card title={t.title} hint={t.hint}>
        {empty ? (
          <p className="flex items-center gap-2 text-[15px] text-success">
            <ShieldCheck className="h-5 w-5" />
            {t.clean}
          </p>
        ) : (
          <ul className="flex flex-col gap-3">
            {r.young_voters.map((s) => (
              <SignalCard
                key={`young-${s.entry_id}`}
                text={t.young
                  .replace("{title}", title(s.entry_id))
                  .replace("{share}", String(Math.round(s.share * 100)))
                  .replace("{young}", String(s.young_votes))
                  .replace("{votes}", String(s.votes))}
                contestId={contest.id}
                voters={{ entryId: s.entry_id }}
                entryHref={entryLink(s.entry_id)}
                onAnnulEntry={() => setAnnulEntry({ id: s.entry_id, title: title(s.entry_id) })}
              />
            ))}
            {r.bursts.map((s) => (
              <SignalCard
                key={`burst-${s.entry_id}`}
                text={t.burst
                  .replace("{title}", title(s.entry_id))
                  .replace("{votes}", String(s.votes))
                  .replace("{date}", formatBishkekDateTime(s.window_start))}
                contestId={contest.id}
                voters={{ entryId: s.entry_id }}
                entryHref={entryLink(s.entry_id)}
                onAnnulEntry={() => setAnnulEntry({ id: s.entry_id, title: title(s.entry_id) })}
              />
            ))}
            {r.fast_voters.map((s) => (
              <SignalCard
                key={`fast-${s.user_id}`}
                text={t.fast
                  .replace("{name}", s.name || ct.noName)
                  .replace("{likes}", String(s.likes))
                  .replace("{date}", formatBishkekDateTime(s.window_start))}
                contestId={contest.id}
                voters={{ userIds: [s.user_id] }}
                open
              />
            ))}
            {r.clusters.map((s) => (
              <SignalCard
                key={`cluster-${s.entry_id}-${s.created_hour}`}
                text={t.cluster
                  .replace("{accounts}", String(s.accounts))
                  .replace("{date}", formatBishkekDateTime(s.created_hour))
                  .replace("{title}", title(s.entry_id))}
                contestId={contest.id}
                voters={{ userIds: s.user_ids }}
                entryHref={entryLink(s.entry_id)}
                onAnnulEntry={() => setAnnulEntry({ id: s.entry_id, title: title(s.entry_id) })}
              />
            ))}
          </ul>
        )}
      </Card>

      <Card title={t.annulledTitle} hint={t.annulledHint}>
        <VoterList contestId={contest.id} filter={{}} emptyText={t.annulledEmpty} />
      </Card>

      <ConfirmDialog
        open={!!annulEntry}
        title={ct.entries.annulTitle}
        text={ct.entries.annulText.replace("{title}", annulEntry?.title ?? "")}
        confirmLabel={ct.entries.annul}
        tone="destructive"
        reasonLabel={t.annulReason}
        reasonDefault={t.annulReasonDefault}
        onClose={() => setAnnulEntry(null)}
        onConfirm={async (reason) => {
          const n = await annul.mutateAsync({
            contestId: contest.id,
            entryId: annulEntry!.id,
            reason,
          });
          toast.success(ct.entries.annulled_done.replace("{n}", String(n)));
        }}
      />
    </div>
  );
}

function SignalCard({
  text,
  contestId,
  voters,
  entryHref,
  onAnnulEntry,
  open: initiallyOpen = false,
}: {
  text: string;
  contestId: string;
  voters: { userIds?: string[]; entryId?: string };
  entryHref?: string;
  onAnnulEntry?: () => void;
  open?: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  return (
    <li className="rounded-[12px] border border-warning/40 bg-warning/5 p-3">
      <p className="flex items-start gap-2 text-[15px] font-semibold text-foreground">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
        {text}
      </p>
      <div className="mt-2 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setOpen((v) => !v)}
          aria-expanded={open}
          className={button.outline}
        >
          {open ? t.hideVoters : t.showVoters}
        </button>
        {entryHref ? (
          <a href={entryHref} target="_blank" rel="noreferrer" className={button.ghost}>
            <ExternalLink className="h-4 w-4" />
            {t.openEntry}
          </a>
        ) : null}
        {onAnnulEntry ? (
          <button type="button" onClick={onAnnulEntry} className={button.ghost}>
            {t.annulEntry}
          </button>
        ) : null}
      </div>
      {open ? (
        <div className="mt-3">
          <VoterList contestId={contestId} filter={voters} emptyText={t.noVoters} />
        </div>
      ) : null}
    </li>
  );
}

/** Voters with their account age, likes and actions. */
function VoterList({
  contestId,
  filter,
  emptyText,
}: {
  contestId: string;
  filter: { userIds?: string[]; entryId?: string };
  emptyText: string;
}) {
  const voters = useAdminContestVoters(contestId, filter);
  const annul = useAnnulVotes();
  const restore = useRestoreVotes();
  const ban = useBanFromContests();
  const [annulFor, setAnnulFor] = useState<AdminContestVoter | null>(null);
  const [banFor, setBanFor] = useState<AdminContestVoter | null>(null);

  if (voters.isPending) return <ListSkeleton count={1} thumb={false} />;
  if (voters.isError) return <ErrorBlock onRetry={() => void voters.refetch()} />;
  if (voters.data.length === 0)
    return <p className="text-[14px] text-muted-foreground">{emptyText}</p>;

  return (
    <>
      <ul className="flex flex-col divide-y divide-border rounded-[12px] border border-border bg-card">
        {voters.data.map((v) => {
          const banned =
            !!v.contests_banned_until && Date.parse(v.contests_banned_until) > Date.now();
          return (
            <li
              key={v.user_id}
              className="flex flex-wrap items-center justify-between gap-3 px-3 py-2.5"
            >
              <div className="min-w-0 text-[14px]">
                <p className="font-semibold text-foreground">
                  {v.name || ct.noName}
                  {v.email ? (
                    <span className="ml-2 font-normal text-muted-foreground">{v.email}</span>
                  ) : null}
                </p>
                <p className="flex flex-wrap gap-x-3 text-[13px] text-muted-foreground">
                  {v.account_created_at ? (
                    <span>
                      {t.voter.account.replace("{date}", formatDate(v.account_created_at))}
                    </span>
                  ) : null}
                  <span>{t.voter.votes.replace("{n}", String(v.votes))}</span>
                  {v.annulled > 0 ? (
                    <span className="text-destructive">
                      {t.voter.annulled.replace("{n}", String(v.annulled))}
                    </span>
                  ) : null}
                  {v.voted_at ? <span>{formatBishkekDateTime(v.voted_at)}</span> : null}
                </p>
                <div className="mt-1 flex flex-wrap gap-1">
                  {banned ? (
                    <Tag tone="destructive">
                      {t.voter.banned.replace("{date}", formatDate(v.contests_banned_until!))}
                    </Tag>
                  ) : null}
                  {v.status === "blocked" ? <Tag tone="destructive">{t.voter.blocked}</Tag> : null}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {v.votes > 0 ? (
                  <button type="button" onClick={() => setAnnulFor(v)} className={button.outline}>
                    {t.annulUser}
                  </button>
                ) : null}
                {v.annulled > 0 ? (
                  <button
                    type="button"
                    onClick={() =>
                      void withToast(restore.mutateAsync({ contestId, userId: v.user_id }), (n) =>
                        ct.entries.restoredVotes.replace("{n}", String(n)),
                      )
                    }
                    className={button.ghost}
                  >
                    {t.restoreUser}
                  </button>
                ) : null}
                {banned ? (
                  <button
                    type="button"
                    onClick={() =>
                      void withToast(
                        ban.mutateAsync({ userId: v.user_id, until: null }),
                        t.unbanned,
                      )
                    }
                    className={button.ghost}
                  >
                    {t.unban}
                  </button>
                ) : (
                  <button type="button" onClick={() => setBanFor(v)} className={button.ghost}>
                    {t.ban}
                  </button>
                )}
              </div>
            </li>
          );
        })}
      </ul>

      <ConfirmDialog
        open={!!annulFor}
        title={t.annulUserTitle}
        text={t.annulUserText.replace("{name}", annulFor?.name || ct.noName)}
        confirmLabel={t.annulUser}
        tone="destructive"
        reasonLabel={t.annulReason}
        reasonDefault={t.annulReasonDefault}
        onClose={() => setAnnulFor(null)}
        onConfirm={async (reason) => {
          const n = await annul.mutateAsync({ contestId, userId: annulFor!.user_id, reason });
          toast.success(ct.entries.annulled_done.replace("{n}", String(n)));
        }}
      />
      <BanDialog voter={banFor} onClose={() => setBanFor(null)} />
    </>
  );
}

function BanDialog({ voter, onClose }: { voter: AdminContestVoter | null; onClose: () => void }) {
  const ban = useBanFromContests();
  const [until, setUntil] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!voter) return;
    setUntil(toBishkekInput(new Date(Date.now() + 30 * 86_400_000).toISOString()));
    setReason(t.annulReasonDefault);
    setError(null);
  }, [voter]);

  const submit = () => {
    const iso = fromBishkekInput(until);
    if (!iso || Date.parse(iso) <= Date.now()) return setError(ct.form.dateErrors.invalid);
    if (!reason.trim()) return setError(ct.actions.reasonRequired);
    setError(null);
    ban.mutate(
      { userId: voter!.user_id, until: iso, reason: reason.trim() },
      {
        onSuccess: () => {
          toast.success(t.banned);
          onClose();
        },
        onError: (e) => setError(contestErrorMessage(e, "ru")),
      },
    );
  };

  return (
    <Dialog open={!!voter} onOpenChange={(v) => !v && !ban.isPending && onClose()}>
      <DialogContent className="max-w-[460px] rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="text-[20px]">{t.banTitle}</DialogTitle>
          <DialogDescription className="text-[15px]">
            {t.banText.replace("{name}", voter?.name || ct.noName)}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <Field id="contest-ban-until" label={t.banUntil}>
            <input
              id="contest-ban-until"
              type="datetime-local"
              value={until}
              onChange={(e) => setUntil(e.target.value)}
              className={inputClass}
            />
          </Field>
          <Field id="contest-ban-reason" label={t.banReason}>
            <textarea
              id="contest-ban-reason"
              rows={2}
              maxLength={500}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className={textareaClass}
            />
          </Field>
          {error ? <FormAlert>{error}</FormAlert> : null}
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={ban.isPending}
            className={button.outline}
          >
            {ct.actions.back}
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={ban.isPending}
            className={button.destructive}
          >
            {ban.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.banTitle}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
