import { createFileRoute, Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { AdminPageHeader } from "@/components/admin/AdminUi";
import { Amount, XpTabs } from "@/components/admin/xp/XpStaff";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TableSkeleton } from "@/components/Skeletons";
import { LeagueBadge } from "@/components/xp/LeagueBadge";
import ru from "@/i18n/ru";
import { formatDate } from "@/lib/admin";
import { noindex } from "@/lib/seo";
import { personLabel, useXpSummary } from "@/lib/xpAdmin";

/*
 * «Опыт и лиги» — the admin's summary (docs/xp.md, «Персонал»; spec 11.3):
 * people by league, the week's awards by source, the queue of hike claims,
 * the staff's top by decisions, the battle's participants by region (zero
 * until the battle exists). One query, admin_xp_summary.
 */

const t = ru.admin.xp;
const s = t.summary;

export const Route = createFileRoute("/admin/xp/")({
  head: () => ({ meta: [{ title: `${t.title} — Tourricon` }, noindex()] }),
  component: SummaryPage,
});

function Card({
  title,
  hint,
  children,
  testId,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <section
      data-testid={testId}
      className="flex flex-col gap-3 rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)]"
    >
      <div>
        <h2 className="text-[15px] font-bold text-foreground">{title}</h2>
        {hint ? <p className="text-[13px] text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Stat({ value, label }: { value: ReactNode; label: string }) {
  return (
    <div>
      <p className="text-[24px] font-bold tabular-nums leading-tight text-foreground">{value}</p>
      <p className="text-[13px] text-muted-foreground">{label}</p>
    </div>
  );
}

function SummaryPage() {
  const q = useXpSummary();
  return (
    <div>
      <XpTabs active="summary" />
      <AdminPageHeader title={t.title} />
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError ? (
        <ErrorBlock onRetry={() => void q.refetch()} />
      ) : (
        <div className="grid gap-4 md:grid-cols-2" data-testid="xp-summary">
          <Card title={s.leagues}>
            <Stat value={q.data.people} label={s.people} />
            <ul className="flex flex-col gap-1.5">
              {q.data.leagues.map((l) => (
                <li key={l.code} className="flex items-center justify-between gap-2 text-[14px]">
                  <LeagueBadge league={l.code} size="sm" name={l.names.ru} />
                  <span className="tabular-nums text-foreground">{l.people}</span>
                </li>
              ))}
            </ul>
          </Card>

          <Card title={s.week} testId="xp-summary-week">
            <div className="flex flex-wrap gap-6">
              <Stat value={<Amount value={q.data.week.gained} />} label={s.gained} />
              <Stat value={<Amount value={-q.data.week.taken} />} label={s.taken} />
              <Stat value={q.data.week.reversed} label={s.reversed} />
              <Stat value={q.data.week.people} label={s.peopleWeek} />
            </div>
            {q.data.week.by_source.length ? (
              <ul className="flex flex-col gap-1 text-[14px]">
                {q.data.week.by_source.map((r) => (
                  <li key={r.source} className="flex justify-between gap-2">
                    <Link
                      to="/admin/xp/ledger"
                      search={{ source: r.source }}
                      className="text-foreground hover:text-primary"
                    >
                      {t.sources[r.source] ?? r.source}
                      <span className="ml-1.5 text-muted-foreground">· {r.rows}</span>
                    </Link>
                    <Amount value={r.amount} />
                  </li>
                ))}
              </ul>
            ) : null}
          </Card>

          <Card title={s.queue}>
            {q.data.queue.pending + q.data.queue.info_requested === 0 ? (
              <p className="text-[14px] text-muted-foreground">{s.queueEmpty}</p>
            ) : (
              <>
                <div className="flex flex-wrap gap-6">
                  <Stat value={q.data.queue.pending} label={s.pending} />
                  <Stat value={q.data.queue.info_requested} label={s.infoRequested} />
                </div>
                {q.data.queue.oldest_at ? (
                  <p className="text-[13px] text-muted-foreground">
                    {s.oldest.replace("{date}", formatDate(q.data.queue.oldest_at))}
                  </p>
                ) : null}
              </>
            )}
          </Card>

          <Card title={s.top} hint={s.topHint}>
            {q.data.top_moderators.length === 0 ? (
              <p className="text-[14px] text-muted-foreground">{s.topEmpty}</p>
            ) : (
              <ol className="flex flex-col gap-1 text-[14px]">
                {q.data.top_moderators.map((m) => (
                  <li key={m.actor_id} className="flex justify-between gap-2">
                    <Link
                      to="/admin/xp/ledger"
                      search={{ actor: m.actor_id }}
                      className="font-semibold text-foreground hover:text-primary"
                    >
                      {m.name || personLabel(m.nick)}
                    </Link>
                    <span className="text-muted-foreground tabular-nums">
                      {m.decisions} {s.decisions} · {m.manual} {s.manual}
                    </span>
                  </li>
                ))}
              </ol>
            )}
          </Card>

          <div className="md:col-span-2">
            <Card title={s.regions} {...(q.data.battle ? {} : { hint: s.noBattle })}>
              <ul className="grid gap-x-6 gap-y-1 text-[14px] sm:grid-cols-2 lg:grid-cols-3">
                {q.data.participants_by_region.map((r) => (
                  <li key={r.code} className="flex justify-between gap-2">
                    <span className="text-foreground">{r.names.ru}</span>
                    <span className="tabular-nums text-muted-foreground">
                      {r.participants} {s.participants}
                    </span>
                  </li>
                ))}
              </ul>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
