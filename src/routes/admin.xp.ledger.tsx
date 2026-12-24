import { useQuery } from "@tanstack/react-query";
import { createFileRoute, Link } from "@tanstack/react-router";
import { Loader2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  AdminPageHeader,
  DateField,
  FilterBar,
  SearchField,
  SelectField,
  TableMessage,
  table,
} from "@/components/admin/AdminUi";
import {
  Amount,
  ReverseButton,
  RowReason,
  RowState,
  XpReverseDialog,
  XpUserBlock,
} from "@/components/admin/xp/XpStaff";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TableSkeleton } from "@/components/Skeletons";
import staffTexts from "@/i18n/staffTexts";
import { formatDateTime } from "@/lib/admin";
import { useAuth } from "@/lib/auth";
import { rpc } from "@/lib/rpc";
import { staffHead } from "@/lib/seo";
import { isAdminProfile } from "@/lib/staff";
import { cn } from "@/lib/utils";
import {
  canReverse,
  personLabel,
  sourceLabel,
  whoLabel,
  useStaffXpUser,
  useXpLedger,
  type XpLedgerRow,
} from "@/lib/xpAdmin";
import { XP_SOURCES, type XpSource } from "@/lib/adminLists";

/*
 * «Журнал опыта» (docs/xp.md, «Персонал»; spec 11.2): every award, deduction
 * and reversal, newest first. Filters: the person, the source, who acted, the
 * period (days by Bishkek). Filtered by a person, the page shows his «Опыт»
 * block with «Начислить», «Снять» and closed access. Moderators and the
 * admin; a traveller never sees the ledger.
 */

type Search = { user?: string; actor?: string; source?: XpSource; from?: string; to?: string };

const t = staffTexts.admin.xp;
const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v);
const isId = (v: unknown): v is string =>
  typeof v === "string" &&
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

export const Route = createFileRoute("/admin/xp/ledger")({
  head: staffHead((s) => `${s.admin.xp.ledgerTitle} — Tourricon`),
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(isId(s["user"]) ? { user: s["user"] } : {}),
    ...(isId(s["actor"]) ? { actor: s["actor"] } : {}),
    ...(typeof s["source"] === "string" && (XP_SOURCES as readonly string[]).includes(s["source"])
      ? { source: s["source"] as XpSource }
      : {}),
    ...(isDay(s["from"]) ? { from: s["from"] } : {}),
    ...(isDay(s["to"]) ? { to: s["to"] } : {}),
  }),
  component: LedgerPage,
});

function LedgerPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const { profile, user } = useAuth();
  const admin = isAdminProfile(profile);
  const ledger = useXpLedger(search);
  const rows = ledger.data?.pages.flat() ?? [];
  const [reverse, setReverse] = useState<XpLedgerRow | null>(null);
  const viewer = { id: user?.id ?? "", admin };

  const set = (patch: { [K in keyof Search]?: Search[K] | undefined }) =>
    void navigate({
      search: (prev) => {
        const merged: Record<string, string | undefined> = { ...prev, ...patch };
        const next: Search = {};
        if (merged["user"]) next.user = merged["user"];
        if (merged["actor"]) next.actor = merged["actor"];
        if (merged["source"]) next.source = merged["source"] as XpSource;
        if (merged["from"]) next.from = merged["from"];
        if (merged["to"]) next.to = merged["to"];
        return next;
      },
      replace: true,
    });
  const filtered = !!(search.user || search.actor || search.source || search.from || search.to);

  return (
    <div>
      <AdminPageHeader title={t.ledgerTitle} />
      <p className="-mt-3 mb-4 text-[14px] text-muted-foreground">{t.ledgerHint}</p>

      <FilterBar>
        <PersonFilter
          label={t.filters.person}
          placeholder={t.filters.personPlaceholder}
          value={search.user}
          onChange={(user) => set({ user })}
          testId="xp-filter-person"
        />
        <SelectField
          label={t.columns.source}
          value={search.source}
          onChange={(source) => set({ source })}
          allLabel={t.filters.allSources}
          options={XP_SOURCES.map((s) => ({ value: s, label: t.sources[s] }))}
          className="w-[calc(50%-4px)] sm:w-52"
        />
        <PersonFilter
          label={t.filters.actor}
          placeholder={t.filters.actorPlaceholder}
          value={search.actor}
          onChange={(actor) => set({ actor })}
          testId="xp-filter-actor"
        />
        <DateField label={t.filters.from} value={search.from} onChange={(from) => set({ from })} />
        <DateField label={t.filters.to} value={search.to} onChange={(to) => set({ to })} />
        {filtered ? (
          <button
            type="button"
            onClick={() => void navigate({ search: {}, replace: true })}
            className="h-11 lg:h-10 px-2 text-[14px] font-semibold text-primary hover:underline"
          >
            {t.filters.reset}
          </button>
        ) : null}
      </FilterBar>

      {search.user ? (
        <section className="mb-5 rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)]">
          <XpUserBlock userId={search.user} />
        </section>
      ) : null}

      {ledger.isPending ? (
        <TableSkeleton />
      ) : ledger.isError ? (
        <ErrorBlock onRetry={() => void ledger.refetch()} />
      ) : (
        <>
          <div className={cn(table.wrap, ledger.isPlaceholderData && "opacity-60")}>
            <table className={table.table} data-testid="xp-ledger">
              <thead>
                <tr>
                  <th className={table.th}>{t.columns.date}</th>
                  <th className={table.th}>{t.columns.person}</th>
                  <th className={cn(table.th, "text-right")}>{t.columns.amount}</th>
                  <th className={table.th}>{t.columns.source}</th>
                  <th className={table.th}>{t.columns.actor}</th>
                  <th className={table.th}>{t.columns.reason}</th>
                  <th className={table.th}>
                    <span className="sr-only">{t.reversed}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 ? (
                  <TableMessage colSpan={7}>{t.empty}</TableMessage>
                ) : (
                  rows.map((row) => (
                    <tr key={row.id} className={table.row} data-testid="xp-ledger-row">
                      <td className={cn(table.td, "whitespace-nowrap text-muted-foreground")}>
                        {formatDateTime(row.created_at)}
                        <span className="block text-[12px]">#{row.id}</span>
                      </td>
                      <td className={cn(table.td, "whitespace-nowrap")}>
                        <button
                          type="button"
                          onClick={() => set({ user: row.user_id })}
                          className="font-semibold text-foreground hover:text-primary"
                        >
                          {whoLabel(row.nick, row.name)}
                        </button>
                        {row.name && row.nick ? (
                          <span className="ml-1.5 text-[12px] text-muted-foreground">
                            @{row.nick}
                          </span>
                        ) : null}
                        <Link
                          to="/admin/users"
                          search={{ card: row.user_id }}
                          className="ml-2 text-[12px] font-semibold text-primary hover:underline"
                        >
                          {t.openCard}
                        </Link>
                      </td>
                      <td className={cn(table.td, "text-right")}>
                        <Amount value={row.amount} />
                      </td>
                      <td className={cn(table.td, "whitespace-nowrap")}>
                        {sourceLabel(row)}
                        {row.source_ref && row.source !== "manual" ? (
                          <span className="block max-w-[180px] truncate text-[12px] text-muted-foreground">
                            {row.rule_code} · {row.source_ref}
                          </span>
                        ) : null}
                      </td>
                      <td className={cn(table.td, "whitespace-nowrap")}>
                        {row.actor_id ? (
                          <button
                            type="button"
                            onClick={() => set({ actor: row.actor_id ?? undefined })}
                            className="text-foreground hover:text-primary"
                          >
                            {whoLabel(row.actor_nick, row.actor_name)}
                          </button>
                        ) : (
                          <span className="text-muted-foreground">{t.filters.system}</span>
                        )}
                      </td>
                      <td className={cn(table.td, "text-[13px]")}>
                        <RowReason row={row} />
                      </td>
                      <td className={cn(table.td, "whitespace-nowrap text-right")}>
                        <RowState row={row} />
                        {canReverse(row, viewer) ? (
                          <ReverseButton onClick={() => setReverse(row)} />
                        ) : null}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {ledger.hasNextPage ? (
            <div className="mt-4 flex justify-center">
              <button
                type="button"
                onClick={() => void ledger.fetchNextPage()}
                disabled={ledger.isFetchingNextPage}
                className="inline-flex h-11 lg:h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold hover:bg-secondary disabled:opacity-60"
              >
                {ledger.isFetchingNextPage ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {t.more}
              </button>
            </div>
          ) : null}
        </>
      )}
      <XpReverseDialog row={reverse} name="" onClose={() => setReverse(null)} />
    </div>
  );
}

type Found = { id: string; name: string | null; email: string | null };

/**
 * A person for a filter: searched by name or e-mail (admin_list_users, which
 * moderators may call too); once chosen — a chip with his name and «×».
 */
function PersonFilter({
  label,
  placeholder,
  value,
  onChange,
  testId,
}: {
  label: string;
  placeholder: string;
  value: string | undefined;
  onChange: (id: string | undefined) => void;
  testId: string;
}) {
  const chosen = useStaffXpUser(value);
  const [text, setText] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const found = useQuery({
    queryKey: ["admin", "xp-person-search", text],
    enabled: text.length >= 2,
    queryFn: async () =>
      (await rpc<Found[]>("admin_list_users", { _search: text, _limit: 8, _offset: 0 })) ?? [],
  });

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (box.current && !box.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  if (value) {
    const d = chosen.data;
    return (
      <span
        data-testid={testId}
        className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-primary/40 bg-secondary pl-3 pr-1 text-[14px] font-semibold text-primary"
      >
        <span className="text-[12px] font-medium text-muted-foreground">{label}:</span>
        {d ? d.name || personLabel(d.nick) : "…"}
        <button
          type="button"
          onClick={() => onChange(undefined)}
          aria-label={t.filters.clearPerson}
          className="inline-flex h-11 lg:h-8 w-11 lg:w-8 items-center justify-center rounded-[8px] hover:bg-card"
        >
          <X className="h-4 w-4" />
        </button>
      </span>
    );
  }

  return (
    <div ref={box} className="relative w-full sm:w-60" data-testid={testId}>
      <SearchField
        value={text}
        onChange={(v) => {
          setText(v);
          setOpen(true);
        }}
        placeholder={placeholder}
      />
      {open && text.length >= 2 ? (
        <ul className="absolute left-0 right-0 top-11 z-20 max-h-72 overflow-y-auto rounded-[12px] border border-border bg-card p-1 shadow-lg">
          {found.isPending ? (
            <li className="px-3 py-2 text-[14px] text-muted-foreground">…</li>
          ) : (found.data ?? []).length === 0 ? (
            <li className="px-3 py-2 text-[14px] text-muted-foreground">{t.empty}</li>
          ) : (
            (found.data ?? []).map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => {
                    setOpen(false);
                    setText("");
                    onChange(p.id);
                  }}
                  className="flex w-full flex-col rounded-[8px] px-3 py-1.5 text-left hover:bg-secondary"
                >
                  <span className="text-[14px] font-semibold text-foreground">{p.name || "—"}</span>
                  {p.email ? (
                    <span className="text-[12px] text-muted-foreground">{p.email}</span>
                  ) : null}
                </button>
              </li>
            ))
          )}
        </ul>
      ) : null}
    </div>
  );
}
