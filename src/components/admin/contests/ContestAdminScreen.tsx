import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, ExternalLink, Settings } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { Tag } from "@/components/admin/AdminUi";
import { CommentsTab } from "@/components/admin/contests/CommentsTab";
import {
  button,
  ConfirmDialog,
  ContestStatusTag,
} from "@/components/admin/contests/ContestAdminUi";
import { EntriesTab } from "@/components/admin/contests/EntriesTab";
import { ExportTab } from "@/components/admin/contests/ExportTab";
import { ModerationTab } from "@/components/admin/contests/ModerationTab";
import { ResultsTab } from "@/components/admin/contests/ResultsTab";
import { VotesTab } from "@/components/admin/contests/VotesTab";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import staffTexts from "@/i18n/staffTexts";
import {
  formatBishkekDateTime,
  useAdminContest,
  useAdminContests,
  useCloseContestVoting,
  useOpenContestEntries,
  useSetContestStatus,
  type AdminContest,
} from "@/lib/contestsAdmin";
import type { ContestAdminTab } from "@/lib/contestSearch";
import { useAuth } from "@/lib/auth";
import { isAdminProfile } from "@/lib/staff";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.contests;

type ContestTab = ContestAdminTab;

/** /admin/contests/:id — the contest's state, stage actions and six tabs. */
/** The tabs a moderator gets (docs/moderators.md): moderation, comments and reports. */
const MODERATOR_TABS: readonly ContestTab[] = ["moderation", "comments"];

export function ContestAdminScreen({ id, tab: wanted }: { id: string; tab: ContestTab }) {
  const navigate = useNavigate();
  const contest = useAdminContest(id);
  const list = useAdminContests();
  const admin = isAdminProfile(useAuth().profile);
  // A moderator asking for an admin tab (an old link) lands on the moderation tab.
  const tab: ContestTab = admin || MODERATOR_TABS.includes(wanted) ? wanted : "moderation";

  if (contest.isPending) return <LoadingBlock />;
  if (contest.isError) return <ErrorBlock onRetry={() => void contest.refetch()} />;
  const c = contest.data;
  if (!c) return <p className="text-[15px] text-muted-foreground">{t.notFound}</p>;
  const counts = list.data?.find((x) => x.id === id);

  const allTabs: { id: ContestTab; count?: number | undefined }[] = [
    { id: "moderation", count: counts?.pending_count },
    { id: "entries", count: counts?.entries_total },
    { id: "votes" },
    { id: "comments", count: (counts?.reports_new ?? 0) + (counts?.comments_pending ?? 0) },
    { id: "results" },
    { id: "export" },
  ];
  const tabs = admin ? allTabs : allTabs.filter((x) => MODERATOR_TABS.includes(x.id));

  return (
    <div className="flex flex-col gap-5">
      <div>
        <Link
          to="/admin/contests"
          className="inline-flex min-h-10 items-center gap-1.5 text-[14px] font-semibold text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" />
          {t.back}
        </Link>
        <div className="mt-1 flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-[24px] font-bold leading-tight text-foreground md:text-[26px]">
              {c.title}
            </h1>
            <div className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
              <ContestStatusTag status={c.status} />
              {c.is_demo ? <Tag>{t.demo}</Tag> : null}
              <span>/{c.slug}</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <a
              href={`/contests/${c.slug}`}
              target="_blank"
              rel="noreferrer"
              className={button.outline}
            >
              <ExternalLink className="h-4 w-4" />
              {t.detail.openSite}
            </a>
            {admin ? (
              <Link
                to="/admin/contests/$contestId/edit"
                params={{ contestId: c.id }}
                className={button.outline}
              >
                <Settings className="h-4 w-4" />
                {t.detail.edit}
              </Link>
            ) : null}
          </div>
        </div>
      </div>

      {admin ? <StageActions contest={c} /> : null}

      {counts ? (
        <dl className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label={t.detail.stats.entries} value={counts.entries_count} />
          <Stat label={t.detail.stats.pending} value={counts.pending_count} warn />
          <Stat label={t.detail.stats.votes} value={counts.votes_count} />
          <Stat label={t.detail.stats.reports} value={counts.reports_new} warn />
        </dl>
      ) : null}

      <div
        role="tablist"
        aria-label={t.detail.tabsLabel}
        className="inline-flex max-w-full overflow-x-auto rounded-[12px] border border-border bg-card p-1"
      >
        {tabs.map((x) => (
          <button
            key={x.id}
            type="button"
            role="tab"
            id={`contest-admin-tab-${x.id}`}
            aria-selected={tab === x.id}
            aria-controls={`contest-admin-panel-${x.id}`}
            onClick={() =>
              void navigate({
                to: "/admin/contests/$contestId",
                params: { contestId: id },
                search: x.id === "moderation" ? {} : { tab: x.id },
                replace: true,
              })
            }
            className={cn(
              "inline-flex h-10 shrink-0 items-center gap-2 rounded-[8px] px-3 text-[14px] font-medium transition-colors duration-150",
              tab === x.id
                ? "bg-secondary font-semibold text-primary"
                : "text-muted-foreground hover:text-foreground",
            )}
          >
            {t.detail.tabs[x.id]}
            {x.count ? (
              <span className="text-[13px] tabular-nums opacity-80">{x.count}</span>
            ) : null}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={`contest-admin-panel-${tab}`}
        aria-labelledby={`contest-admin-tab-${tab}`}
      >
        {tab === "moderation" ? <ModerationTab contest={c} /> : null}
        {tab === "entries" ? <EntriesTab contest={c} /> : null}
        {tab === "votes" ? <VotesTab contest={c} /> : null}
        {tab === "comments" ? <CommentsTab contest={c} /> : null}
        {tab === "results" ? <ResultsTab contest={c} /> : null}
        {tab === "export" ? <ExportTab contest={c} /> : null}
      </div>
    </div>
  );
}

function Stat({ label, value, warn = false }: { label: string; value: number; warn?: boolean }) {
  return (
    <div className="rounded-[12px] border border-border bg-card px-4 py-3 shadow-[var(--shadow-card)]">
      <dt className="text-[13px] text-muted-foreground">{label}</dt>
      <dd
        className={cn(
          "mt-0.5 text-[22px] font-bold tabular-nums",
          warn && value > 0 ? "text-warning" : "text-foreground",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

type StageAction = "announce" | "openEntries" | "closeVoting" | "cancel";

/** «Опубликовать анонс», «Открыть приём сейчас», «Закрыть голосование досрочно», «Отменить конкурс». */
function StageActions({ contest: c }: { contest: AdminContest }) {
  const setStatus = useSetContestStatus();
  const openEntries = useOpenContestEntries();
  const closeVoting = useCloseContestVoting();
  const [open, setOpen] = useState<StageAction | null>(null);
  const a = t.actions;

  const available: StageAction[] = [];
  if (c.status === "draft") available.push("announce", "openEntries");
  if (c.status === "announced") available.push("openEntries");
  if (c.status === "accepting" || c.status === "voting") available.push("closeVoting");
  if (c.status !== "finished" && c.status !== "cancelled") available.push("cancel");
  if (available.length === 0) return null;

  const votingStarted = !!c.voting_open_at && Date.parse(c.voting_open_at) <= Date.now();
  const date = (iso: string | null) => (iso ? formatBishkekDateTime(iso) : "—");

  const labels: Record<StageAction, string> = {
    announce: a.announce,
    openEntries: a.openEntries,
    closeVoting: a.closeVoting,
    cancel: a.cancel,
  };

  return (
    <div className="flex flex-wrap gap-2">
      {available.map((x) => (
        <button
          key={x}
          type="button"
          onClick={() => setOpen(x)}
          disabled={x === "closeVoting" && !votingStarted}
          title={x === "closeVoting" && !votingStarted ? a.closeVotingNotYet : undefined}
          className={
            x === "cancel"
              ? cn(button.outline, "text-destructive")
              : x === "closeVoting"
                ? button.outline
                : button.primary
          }
        >
          {labels[x]}
        </button>
      ))}

      <ConfirmDialog
        open={open === "announce"}
        title={a.announceTitle}
        text={a.announceText.replace("{date}", date(c.entries_open_at))}
        confirmLabel={a.announce}
        onClose={() => setOpen(null)}
        onConfirm={async () => {
          await setStatus.mutateAsync({ id: c.id, status: "announced" });
          toast.success(a.done.announced);
        }}
      />
      <ConfirmDialog
        open={open === "openEntries"}
        title={a.openEntriesTitle}
        text={a.openEntriesText.replace("{date}", date(c.entries_close_at))}
        confirmLabel={a.openEntries}
        onClose={() => setOpen(null)}
        onConfirm={async () => {
          await openEntries.mutateAsync(c.id);
          toast.success(a.done.accepting);
        }}
      />
      <ConfirmDialog
        open={open === "closeVoting"}
        title={a.closeVotingTitle}
        text={a.closeVotingText}
        confirmLabel={a.closeVoting}
        tone="destructive"
        onClose={() => setOpen(null)}
        onConfirm={async () => {
          await closeVoting.mutateAsync(c.id);
          toast.success(a.done.judging);
        }}
      />
      <ConfirmDialog
        open={open === "cancel"}
        title={a.cancelTitle}
        text={a.cancelText}
        confirmLabel={a.cancel}
        tone="destructive"
        reasonLabel={a.cancelReason}
        onClose={() => setOpen(null)}
        onConfirm={async (reason) => {
          await setStatus.mutateAsync({ id: c.id, status: "cancelled", reason });
          toast.success(a.done.cancelled);
        }}
      />
    </div>
  );
}
