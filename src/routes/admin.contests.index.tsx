import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { Plus } from "lucide-react";
import {
  AdminPageHeader,
  FilterBar,
  SelectField,
  TableMessage,
  Tag,
  Thumb,
  table,
} from "@/components/admin/AdminUi";
import { button, ContestStatusTag } from "@/components/admin/contests/ContestAdminUi";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TableSkeleton } from "@/components/Skeletons";
import staffTexts from "@/i18n/staffTexts";
import { useAuth } from "@/lib/auth";
import { formatBishkekDay, useAdminContests } from "@/lib/contestsAdmin";
import { isAdminProfile } from "@/lib/staff";
import { cn } from "@/lib/utils";
import type { AdminContestListItem, ContestStatus } from "@/types/contests";
import { noindex } from "@/lib/seo";

const STATUSES: ContestStatus[] = [
  "draft",
  "announced",
  "accepting",
  "voting",
  "judging",
  "finished",
  "cancelled",
];

type Search = { status?: ContestStatus };

export const Route = createFileRoute("/admin/contests/")({
  head: () => ({ meta: [noindex()] }),
  validateSearch: (s: Record<string, unknown>): Search =>
    STATUSES.includes(s["status"] as ContestStatus) ? { status: s["status"] as ContestStatus } : {},
  component: ContestsPage,
});

const t = staffTexts.admin.contests;

function ContestsPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const contests = useAdminContests();
  const rows = (contests.data ?? []).filter((c) => !search.status || c.status === search.status);
  // Creating contests stays with the admin (docs/moderators.md).
  const admin = isAdminProfile(useAuth().profile);

  return (
    <div>
      <AdminPageHeader title={t.title} count={contests.data?.length}>
        {admin ? (
          <Link to="/admin/contests/new" className={button.primary}>
            <Plus className="h-4 w-4" />
            {t.create}
          </Link>
        ) : null}
      </AdminPageHeader>

      <FilterBar>
        <SelectField
          label={t.statusLabel}
          value={search.status}
          onChange={(status) =>
            void navigate({
              to: "/admin/contests",
              search: status ? { status } : {},
              replace: true,
            })
          }
          allLabel={t.allStatuses}
          options={STATUSES.map((value) => ({ value, label: t.statuses[value] }))}
          className="w-full sm:w-60"
        />
      </FilterBar>

      {contests.isPending ? (
        <TableSkeleton />
      ) : contests.isError ? (
        <ErrorBlock onRetry={() => void contests.refetch()} />
      ) : (
        <div className={table.wrap}>
          <table className={table.table}>
            <thead>
              <tr>
                <th className={table.th}>{t.columns.contest}</th>
                <th className={table.th}>{t.columns.status}</th>
                <th className={table.th}>{t.columns.dates}</th>
                <th className={cn(table.th, "text-right")}>{t.columns.entries}</th>
                <th className={cn(table.th, "text-right")}>{t.columns.votes}</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <TableMessage colSpan={5}>{search.status ? t.emptyFiltered : t.empty}</TableMessage>
              ) : (
                rows.map((c) => <ContestRow key={c.id} contest={c} />)
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function stageWindow(label: string, from: string | null, to: string | null) {
  if (!from || !to) return null;
  return label.replace("{from}", formatBishkekDay(from)).replace("{to}", formatBishkekDay(to));
}

function ContestRow({ contest: c }: { contest: AdminContestListItem }) {
  const entries = stageWindow(t.entriesWindow, c.entries_open_at, c.entries_close_at);
  const voting = stageWindow(t.votingWindow, c.voting_open_at, c.voting_close_at);
  return (
    <tr className={table.row}>
      <td className={table.td}>
        <div className="flex min-w-[240px] items-center gap-3">
          <Thumb url={c.cover_url} />
          <div className="min-w-0">
            <Link
              to="/admin/contests/$contestId"
              params={{ contestId: c.id }}
              className="line-clamp-2 font-semibold text-foreground hover:text-primary"
            >
              {c.title}
            </Link>
            <p className="flex items-center gap-2 text-[13px] text-muted-foreground">
              <span className="truncate">/{c.slug}</span>
              {c.is_demo ? <Tag>{t.demo}</Tag> : null}
            </p>
          </div>
        </div>
      </td>
      <td className={table.td}>
        <ContestStatusTag status={c.status} />
      </td>
      <td className={cn(table.td, "whitespace-nowrap text-[13px] text-muted-foreground")}>
        {entries || voting ? (
          <>
            {entries ? <p>{entries}</p> : null}
            {voting ? <p>{voting}</p> : null}
          </>
        ) : (
          t.noDates
        )}
      </td>
      <td className={cn(table.td, "text-right")}>
        <p className="font-semibold tabular-nums text-foreground">{c.entries_count}</p>
        <div className="mt-0.5 flex flex-col items-end gap-1">
          {c.pending_count > 0 ? (
            <Tag tone="warning">{t.pendingBadge.replace("{n}", String(c.pending_count))}</Tag>
          ) : null}
          {c.reports_new > 0 ? (
            <Tag tone="destructive">{t.reportsBadge.replace("{n}", String(c.reports_new))}</Tag>
          ) : null}
        </div>
      </td>
      <td className={cn(table.td, "text-right font-semibold tabular-nums")}>{c.votes_count}</td>
    </tr>
  );
}
