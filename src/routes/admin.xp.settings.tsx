import { createFileRoute } from "@tanstack/react-router";
import { Check, ChevronDown, Loader2 } from "lucide-react";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import { AdminPageHeader, dialogButton, Tag } from "@/components/admin/AdminUi";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { FormAlert } from "@/components/auth/AuthForm";
import { ErrorBlock } from "@/components/LoadingBlock";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TableSkeleton } from "@/components/Skeletons";
import { LeagueBadge } from "@/components/xp/LeagueBadge";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { staffHead } from "@/lib/seo";
import { cn } from "@/lib/utils";
import type { LangText } from "@/lib/xp";
import {
  useSaveXpAchievements,
  useSaveXpBattleRegions,
  useSaveXpLeagues,
  useSaveXpRules,
  useXpLeaguePreview,
  useXpSettings,
  xpErrorMessage,
  type XpAchievementSetting,
  type XpLeaguePreview,
  type XpBattleRegionSetting,
  type XpLeagueSetting,
  type XpRuleSetting,
  type XpSettings,
} from "@/lib/xpAdmin";

/*
 * «Настройки опыта» (docs/xp.md, «Персонал»; spec 11.3): experience for each
 * source, the moderators' limits and the claims' limits, the leagues (names,
 * thresholds, perks), the achievements (on/off, bonus, texts — not the
 * condition), the battle regions' link to the catalogue's regions. Admin
 * only. A save changes no past award; a change of the league thresholds
 * recounts everyone's league quietly.
 */

type Tab = "rules" | "limits" | "leagues" | "achievements" | "regions";

const t = staffTexts.admin.xp;
const st = t.settings;
const LANGS = ["ru", "en", "ky"] as const;

export const Route = createFileRoute("/admin/xp/settings")({
  head: staffHead((s) => `${s.admin.xp.settings.title} — Tourricon`),
  component: SettingsPage,
});

const input =
  "h-11 lg:h-9 rounded-[8px] border border-input bg-card px-2 text-[14px] tabular-nums text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";

function SettingsPage() {
  const q = useXpSettings();
  const [tab, setTab] = useState<Tab>("rules");
  // The open tab's unsaved changes: switching tabs drops them, so ask first.
  const [dirty, setDirty] = useState(false);
  const switchTab = (next: Tab) => {
    if (next === tab || (dirty && !window.confirm(st.leaveUnsaved))) return;
    setDirty(false);
    setTab(next);
  };
  return (
    <div>
      <AdminPageHeader title={st.title} />
      <p className="-mt-3 mb-4 max-w-[760px] text-[14px] text-muted-foreground">{st.hint}</p>
      <SegmentedTabs
        value={tab}
        onChange={switchTab}
        items={(Object.keys(st.tabs) as Tab[]).map((value) => ({ value, label: st.tabs[value] }))}
      />
      {q.isPending ? (
        <TableSkeleton />
      ) : q.isError ? (
        <ErrorBlock onRetry={() => void q.refetch()} />
      ) : tab === "rules" ? (
        <RulesTab key="rules" settings={q.data} kinds={["earn", "claim"]} onDirty={setDirty} />
      ) : tab === "limits" ? (
        <RulesTab key="limits" settings={q.data} kinds={["limit"]} onDirty={setDirty} />
      ) : tab === "leagues" ? (
        <LeaguesTab settings={q.data} onDirty={setDirty} />
      ) : tab === "achievements" ? (
        <AchievementsTab settings={q.data} onDirty={setDirty} />
      ) : (
        <RegionsTab settings={q.data} onDirty={setDirty} />
      )}
    </div>
  );
}

/** A draft of a list: starts from the saved one, starts again after each save. */
function useDraft<T>(saved: T[]) {
  const [draft, setDraft] = useState<T[]>(saved);
  useEffect(() => setDraft(saved), [saved]);
  const patch = (i: number, p: Partial<T>) =>
    setDraft((d) => d.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return { draft, patch };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

function SaveBar({
  pending,
  dirty,
  error,
  saved,
  onSave,
  invalid = false,
  children,
}: {
  pending: boolean;
  dirty: boolean;
  invalid?: boolean;
  error: string | null;
  saved: boolean;
  onSave: () => void;
  children?: ReactNode;
}) {
  return (
    <div className="sticky bottom-0 z-10 mt-4 flex flex-col gap-2 border-t border-border bg-background/95 py-3 backdrop-blur">
      {error ? <FormAlert>{error}</FormAlert> : null}
      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={onSave}
          disabled={pending || !dirty || invalid}
          className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
        >
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {st.save}
        </button>
        {invalid ? (
          <span className="text-[14px] text-destructive" role="status">
            {st.fillNumbers}
          </span>
        ) : null}
        {saved && !dirty ? (
          <span className="inline-flex items-center gap-1 text-[14px] text-success" role="status">
            <Check className="h-4 w-4" />
            {st.saved}
          </span>
        ) : null}
        {children}
      </div>
    </div>
  );
}

/** The state of a save: the error in words and «Сохранено» until the next change. */
function useSave() {
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  return {
    error,
    saved,
    start: () => {
      setError(null);
      setSaved(false);
    },
    done: () => setSaved(true),
    fail: (e: unknown) => setError(xpErrorMessage(e)),
  };
}

/**
 * A number field's value: an emptied field is NaN (shown empty, so «300» can be
 * cleared and typed anew); a draft with one cannot be saved (hasBadNumber).
 */
const toInt = (v: string) => (v.trim() === "" ? Number.NaN : Math.trunc(Number(v)));
const shown = (n: number) => (Number.isFinite(n) ? n : "");
const hasBadNumber = (v: unknown): boolean =>
  typeof v === "number"
    ? !Number.isFinite(v)
    : Array.isArray(v)
      ? v.some(hasBadNumber)
      : v !== null && typeof v === "object"
        ? Object.values(v).some(hasBadNumber)
        : false;

/** Tells the page whether the tab has unsaved changes. */
function useReportDirty(dirty: boolean, onDirty: (d: boolean) => void) {
  useEffect(() => onDirty(dirty), [dirty, onDirty]);
}

/* ---------------- Rules and limits ---------------- */

function RulesTab({
  settings,
  kinds,
  onDirty,
}: {
  settings: XpSettings;
  kinds: XpRuleSetting["kind"][];
  onDirty: (d: boolean) => void;
}) {
  const kindsKey = kinds.join(",");
  // One array per answer of the database: the draft starts again only after a save.
  const saved = useMemo(
    () => settings.rules.filter((r) => kindsKey.split(",").includes(r.kind)),
    [settings.rules, kindsKey],
  );
  const { draft, patch } = useDraft(saved);
  const save = useSaveXpRules();
  const state = useSave();
  const changed = draft.filter((r, i) => !same(r, saved[i]));
  useReportDirty(changed.length > 0, onDirty);

  const onSave = () => {
    state.start();
    save.mutate(
      changed.map((r) => {
        const before = saved.find((s) => s.code === r.code);
        const params = Object.fromEntries(
          Object.entries(r.params).filter(([k, v]) => !same(v, before?.params[k])),
        );
        return {
          code: r.code,
          ...(r.amount !== before?.amount ? { amount: r.amount } : {}),
          ...(r.enabled !== before?.enabled ? { enabled: r.enabled } : {}),
          ...(Object.keys(params).length ? { params } : {}),
        };
      }),
      { onSuccess: state.done, onError: state.fail },
    );
  };

  const groups = kinds.includes("limit")
    ? [{ kind: "limit" as const, title: null }]
    : (["earn", "claim"] as const).map((kind) => ({ kind, title: st.groups[kind] }));

  return (
    <fieldset
      disabled={save.isPending}
      className="m-0 flex min-w-0 flex-col gap-5 border-0 p-0"
      data-testid={`xp-settings-${kinds.join("-")}`}
    >
      {groups.map((g) => (
        <section
          key={g.kind}
          className="rounded-[12px] border border-border bg-card shadow-[var(--shadow-card)]"
        >
          {g.title ? (
            <h2 className="border-b border-border px-4 py-3 text-[15px] font-bold text-foreground">
              {g.title}
            </h2>
          ) : null}
          <ul className="divide-y divide-border">
            {draft.map((r, i) =>
              r.kind !== g.kind ? null : (
                <li
                  key={r.code}
                  data-rule={r.code}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3"
                >
                  <div className="min-w-[220px] flex-1">
                    <p className="text-[14px] font-semibold text-foreground">
                      {st.rules[r.code] ?? r.code}
                    </p>
                    <p className="text-[12px] text-muted-foreground">{r.code}</p>
                  </div>
                  {r.kind !== "limit" ? (
                    <label className="inline-flex items-center gap-2 text-[14px] text-muted-foreground">
                      <input
                        type="checkbox"
                        checked={r.enabled}
                        onChange={(e) => patch(i, { enabled: e.target.checked })}
                        className="h-4 w-4 accent-[var(--primary)]"
                      />
                      {st.enabled}
                    </label>
                  ) : null}
                  <label className="inline-flex items-center gap-2 text-[14px] text-muted-foreground">
                    {r.kind === "limit" ? st.value : st.amount}
                    <input
                      type="number"
                      min={0}
                      step={1}
                      aria-label={`${st.rules[r.code] ?? r.code}: ${r.kind === "limit" ? st.value : st.amount}`}
                      value={shown(r.amount)}
                      onChange={(e) => patch(i, { amount: toInt(e.target.value) })}
                      className={cn(input, "w-24")}
                    />
                  </label>
                  {Object.entries(r.params).map(([k, v]) => (
                    <label
                      key={k}
                      className="inline-flex items-center gap-2 text-[13px] text-muted-foreground"
                    >
                      {st.params[k] ?? k}
                      {Array.isArray(v) ? (
                        v.map((x, j) => (
                          <input
                            key={j}
                            type="number"
                            min={0}
                            step={1}
                            value={shown(x)}
                            onChange={(e) =>
                              patch(i, {
                                params: {
                                  ...r.params,
                                  [k]: v.map((y, m) => (m === j ? toInt(e.target.value) : y)),
                                },
                              })
                            }
                            className={cn(input, "w-16")}
                          />
                        ))
                      ) : (
                        <input
                          type="number"
                          min={0}
                          step={1}
                          value={shown(v)}
                          onChange={(e) =>
                            patch(i, { params: { ...r.params, [k]: toInt(e.target.value) } })
                          }
                          className={cn(input, "w-20")}
                        />
                      )}
                    </label>
                  ))}
                </li>
              ),
            )}
          </ul>
        </section>
      ))}
      <SaveBar
        pending={save.isPending}
        dirty={changed.length > 0}
        error={state.error}
        saved={state.saved}
        onSave={onSave}
        invalid={hasBadNumber(changed)}
      />
    </fieldset>
  );
}

/* ---------------- Leagues ---------------- */

function LangInputs({
  value,
  onChange,
  label,
  multiline,
  max,
}: {
  value: LangText;
  onChange: (v: LangText) => void;
  label: string;
  multiline?: boolean;
  /** The database's limit (admin_xp_save_*): longer is refused. */
  max: number;
}) {
  return (
    <div className="flex flex-col gap-1">
      {LANGS.map((lang) => (
        <label key={lang} className="flex items-start gap-2 text-[13px]">
          <span className="mt-2 w-7 shrink-0 font-semibold text-muted-foreground">
            {st.langs[lang]}
          </span>
          {multiline ? (
            <textarea
              rows={2}
              aria-label={`${label} ${st.langs[lang]}`}
              maxLength={max}
              value={value[lang]}
              onChange={(e) => onChange({ ...value, [lang]: e.target.value })}
              className={cn(input, "h-auto w-full resize-y py-1.5")}
            />
          ) : (
            <input
              aria-label={`${label} ${st.langs[lang]}`}
              maxLength={max}
              value={value[lang]}
              onChange={(e) => onChange({ ...value, [lang]: e.target.value })}
              className={cn(input, "w-full")}
            />
          )}
        </label>
      ))}
    </div>
  );
}

function LeaguesTab({
  settings,
  onDirty,
}: {
  settings: XpSettings;
  onDirty: (d: boolean) => void;
}) {
  const saved = settings.leagues;
  const { draft, patch } = useDraft<XpLeagueSetting>(saved);
  const save = useSaveXpLeagues();
  const preview = useXpLeaguePreview();
  const state = useSave();
  const [confirm, setConfirm] = useState<XpLeaguePreview | null>(null);
  const changed = draft.filter((l, i) => !same(l, saved[i]));
  useReportDirty(changed.length > 0, onDirty);
  const l = st.league;

  const items = () =>
    changed.map((x) => {
      const before = saved.find((s) => s.code === x.code);
      return {
        code: x.code,
        ...(x.threshold !== before?.threshold ? { threshold: x.threshold } : {}),
        ...(!same(x.names, before?.names) ? { names: x.names } : {}),
        ...(!same(x.perks, before?.perks) ? { perks: x.perks } : {}),
      };
    });
  const commit = () => save.mutate(items(), { onSuccess: state.done, onError: state.fail });

  // New thresholds move people between leagues at once and quietly: the admin
  // first sees how many (and who would get the legend achievement for good).
  const onSave = () => {
    state.start();
    if (!changed.some((x, i) => x.threshold !== saved[i]?.threshold)) return commit();
    preview.mutate(items(), { onSuccess: setConfirm, onError: state.fail });
  };

  return (
    <fieldset
      disabled={save.isPending || preview.isPending}
      className="m-0 min-w-0 border-0 p-0"
      data-testid="xp-settings-leagues"
    >
      <p className="mb-3 max-w-[760px] text-[13px] text-muted-foreground">{l.thresholdsHint}</p>
      <div className="grid gap-4 lg:grid-cols-2">
        {draft.map((x, i) => (
          <section
            key={x.code}
            data-league={x.code}
            className="flex flex-col gap-3 rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)]"
          >
            <div className="flex items-center justify-between gap-2">
              <LeagueBadge league={x.code} name={x.names.ru || x.code} />
              <span
                title={l.colorHint}
                className="inline-flex items-center gap-1.5 text-[12px] text-muted-foreground"
              >
                <span
                  className="h-4 w-4 rounded-full border border-border"
                  style={{ background: `var(${x.color_token})` }}
                />
                {x.color_token}
              </span>
            </div>
            <LangInputs
              label={l.name}
              max={60}
              value={x.names}
              onChange={(names) => patch(i, { names })}
            />
            <div className="flex flex-wrap gap-4">
              <label className="inline-flex items-center gap-2 text-[14px] text-muted-foreground">
                {l.threshold}
                <input
                  type="number"
                  min={0}
                  step={1}
                  aria-label={`${x.names.ru}: ${l.threshold}`}
                  value={shown(x.threshold)}
                  disabled={x.code === "bronze"}
                  onChange={(e) => patch(i, { threshold: toInt(e.target.value) })}
                  className={cn(input, "w-28")}
                />
              </label>
              <label className="inline-flex items-center gap-2 text-[14px] text-muted-foreground">
                {l.esim}
                <input
                  type="number"
                  min={0}
                  max={100}
                  step={1}
                  value={shown(x.perks.esim_percent)}
                  onChange={(e) =>
                    patch(i, {
                      perks: {
                        ...x.perks,
                        esim_percent: toInt(e.target.value),
                      },
                    })
                  }
                  className={cn(input, "w-20")}
                />
              </label>
            </div>
            <div className="flex flex-wrap gap-4 text-[14px] text-muted-foreground">
              {(
                [
                  ["organizer_discounts", l.organizerDiscounts],
                  ["experienced_badge", l.experiencedBadge],
                  ["special_frame", l.specialFrame],
                ] as const
              ).map(([k, label]) => (
                <label key={k} className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={x.perks[k]}
                    onChange={(e) => patch(i, { perks: { ...x.perks, [k]: e.target.checked } })}
                    className="h-4 w-4"
                  />
                  {label}
                </label>
              ))}
            </div>
          </section>
        ))}
      </div>
      <p className="mt-3 text-[12px] text-muted-foreground">{l.colorHint}</p>
      <SaveBar
        pending={save.isPending || preview.isPending}
        dirty={changed.length > 0}
        error={state.error}
        saved={state.saved}
        onSave={onSave}
        invalid={hasBadNumber(changed)}
      />
      <LeaguePreviewDialog
        preview={confirm}
        pending={save.isPending}
        onCancel={() => setConfirm(null)}
        onConfirm={() => {
          setConfirm(null);
          commit();
        }}
      />
    </fieldset>
  );
}

/** «Пороги изменятся у N человек» — before a save of new thresholds. */
function LeaguePreviewDialog({
  preview,
  pending,
  onCancel,
  onConfirm,
}: {
  preview: XpLeaguePreview | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const c = st.league.confirm;
  const fill = (text: string, n: number) => text.replace("{n}", String(n));
  return (
    <Dialog open={!!preview} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="max-w-[480px] rounded-[16px]" data-testid="xp-league-confirm">
        <DialogHeader>
          <DialogTitle className="text-[20px]">{c.title}</DialogTitle>
          <DialogDescription className="text-[15px]">
            {preview && preview.changed > 0
              ? fill(c.changed, preview.changed)
                  .replace("{up}", String(preview.up))
                  .replace("{down}", String(preview.down))
              : c.nobody}
          </DialogDescription>
        </DialogHeader>
        {preview && preview.new_legends > 0 ? (
          <p className="text-[14px] text-foreground">{fill(c.legends, preview.new_legends)}</p>
        ) : null}
        <p className="text-[14px] text-muted-foreground">{c.quiet}</p>
        <DialogFooter className="gap-2 sm:gap-2">
          <button
            type="button"
            onClick={onCancel}
            className={cn(dialogButton, "border border-border bg-card hover:bg-secondary")}
          >
            {c.cancel}
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={pending}
            className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
          >
            {c.ok}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Achievements ---------------- */

function AchievementsTab({
  settings,
  onDirty,
}: {
  settings: XpSettings;
  onDirty: (d: boolean) => void;
}) {
  const saved = settings.achievements;
  const { draft, patch } = useDraft<XpAchievementSetting>(saved);
  const save = useSaveXpAchievements();
  const state = useSave();
  const [open, setOpen] = useState<string | null>(null);
  const changed = draft.filter((a, i) => !same(a, saved[i]));
  useReportDirty(changed.length > 0, onDirty);
  const a = st.achievement;

  const onSave = () => {
    state.start();
    save.mutate(
      changed.map((x) => {
        const before = saved.find((s) => s.code === x.code);
        return {
          code: x.code,
          ...(x.enabled !== before?.enabled ? { enabled: x.enabled } : {}),
          ...(x.bonus !== before?.bonus ? { bonus: x.bonus } : {}),
          ...(!same(x.names, before?.names) ? { names: x.names } : {}),
          ...(!same(x.descriptions, before?.descriptions) ? { descriptions: x.descriptions } : {}),
          ...(!same(x.share_texts, before?.share_texts) ? { share_texts: x.share_texts } : {}),
        };
      }),
      { onSuccess: state.done, onError: state.fail },
    );
  };

  return (
    <fieldset
      disabled={save.isPending}
      className="m-0 min-w-0 border-0 p-0"
      data-testid="xp-settings-achievements"
    >
      <p className="mb-3 text-[13px] text-muted-foreground">{a.conditionHint}</p>
      <ul className="divide-y divide-border rounded-[12px] border border-border bg-card shadow-[var(--shadow-card)]">
        {draft.map((x, i) => (
          <li key={x.code} data-achievement={x.code} className="flex flex-col gap-3 px-4 py-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <div className="min-w-[200px] flex-1">
                <p
                  className={cn(
                    "text-[14px] font-semibold",
                    x.enabled ? "text-foreground" : "text-muted-foreground line-through",
                  )}
                >
                  {x.names.ru}
                </p>
                <p className="text-[12px] text-muted-foreground">
                  {x.code} · {x.descriptions.ru}
                </p>
              </div>
              <Tag>{a.rarity[x.rarity]}</Tag>
              <label className="inline-flex items-center gap-2 text-[14px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={x.enabled}
                  onChange={(e) => patch(i, { enabled: e.target.checked })}
                  className="h-4 w-4"
                />
                {st.enabled}
              </label>
              <label className="inline-flex items-center gap-2 text-[14px] text-muted-foreground">
                {a.bonus}
                <input
                  type="number"
                  min={0}
                  step={1}
                  value={shown(x.bonus)}
                  onChange={(e) => patch(i, { bonus: toInt(e.target.value) })}
                  className={cn(input, "w-20")}
                />
              </label>
              <button
                type="button"
                aria-expanded={open === x.code}
                onClick={() => setOpen((o) => (o === x.code ? null : x.code))}
                className="inline-flex h-11 lg:h-8 items-center gap-1 rounded-[8px] px-2 text-[13px] font-semibold text-primary hover:bg-secondary"
              >
                {a.edit}
                <ChevronDown
                  className={cn("h-4 w-4 transition-transform", open === x.code && "rotate-180")}
                />
              </button>
            </div>
            {open === x.code ? (
              <div className="grid gap-4 md:grid-cols-3">
                <div>
                  <p className="mb-1 text-[13px] font-semibold text-foreground">{a.names}</p>
                  <LangInputs
                    label={a.names}
                    max={60}
                    value={x.names}
                    onChange={(names) => patch(i, { names })}
                  />
                </div>
                <div>
                  <p className="mb-1 text-[13px] font-semibold text-foreground">{a.descriptions}</p>
                  <LangInputs
                    label={a.descriptions}
                    multiline
                    max={200}
                    value={x.descriptions}
                    onChange={(descriptions) => patch(i, { descriptions })}
                  />
                </div>
                <div>
                  <p className="mb-1 text-[13px] font-semibold text-foreground">{a.share}</p>
                  <LangInputs
                    label={a.share}
                    multiline
                    max={280}
                    value={x.share_texts}
                    onChange={(share_texts) => patch(i, { share_texts })}
                  />
                </div>
              </div>
            ) : null}
          </li>
        ))}
      </ul>
      <SaveBar
        pending={save.isPending}
        dirty={changed.length > 0}
        error={state.error}
        saved={state.saved}
        onSave={onSave}
        invalid={hasBadNumber(changed)}
      />
    </fieldset>
  );
}

/* ---------------- Battle regions ---------------- */

function RegionsTab({
  settings,
  onDirty,
}: {
  settings: XpSettings;
  onDirty: (d: boolean) => void;
}) {
  const saved = settings.battle_regions;
  const { draft, patch } = useDraft<XpBattleRegionSetting>(saved);
  const save = useSaveXpBattleRegions();
  const state = useSave();
  const changed = draft.filter((b, i) => b.region_id !== saved[i]?.region_id);
  useReportDirty(changed.length > 0, onDirty);
  const r = st.region;

  const onSave = () => {
    state.start();
    save.mutate(
      changed.map((b) => ({ code: b.code, region_id: b.region_id })),
      { onSuccess: state.done, onError: state.fail },
    );
  };

  return (
    <fieldset
      disabled={save.isPending}
      className="m-0 min-w-0 border-0 p-0"
      data-testid="xp-settings-regions"
    >
      <p className="mb-3 text-[13px] text-muted-foreground">{r.hint}</p>
      <ul className="divide-y divide-border rounded-[12px] border border-border bg-card shadow-[var(--shadow-card)]">
        {draft.map((b, i) => (
          <li key={b.code} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
            <span className="min-w-[200px] flex-1 text-[14px] font-semibold text-foreground">
              {b.names.ru}
            </span>
            {b.is_city ? (
              <span className="text-[14px] text-muted-foreground">{r.city}</span>
            ) : (
              <select
                aria-label={`${b.names.ru}: ${r.catalog}`}
                value={b.region_id ?? ""}
                onChange={(e) => patch(i, { region_id: e.target.value || null })}
                className={cn(input, "w-64")}
              >
                <option value="">{r.none}</option>
                {settings.regions.map((reg) => (
                  <option key={reg.id} value={reg.id}>
                    {reg.name_ru}
                  </option>
                ))}
              </select>
            )}
          </li>
        ))}
      </ul>
      <SaveBar
        pending={save.isPending}
        dirty={changed.length > 0}
        error={state.error}
        saved={state.saved}
        onSave={onSave}
      />
    </fieldset>
  );
}
