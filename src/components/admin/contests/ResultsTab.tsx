import { Award, Calculator, Loader2, Trophy } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { TableMessage, table } from "@/components/admin/AdminUi";
import {
  button,
  Card,
  ConfirmDialog,
  inputClass,
  withToast,
} from "@/components/admin/contests/ContestAdminUi";
import { formatScore } from "@/components/admin/contests/EntriesTab";
import { FormAlert } from "@/components/auth/AuthForm";
import { ListSkeleton } from "@/components/Skeletons";
import staffTexts from "@/i18n/staffTexts";
import { contestErrorMessage } from "@/lib/contests";
import {
  formatBishkekDateTime,
  useAdminContestEntries,
  useAdminContestResults,
  usePublishResults,
  useRecalculateContest,
  useSetPlaces,
  type AdminContest,
} from "@/lib/contestsAdmin";
import { cn } from "@/lib/utils";
import type { AdminContestResults } from "@/types/contests";

const t = staffTexts.admin.contests.results;
const ct = staffTexts.admin.contests;

/** The ranking before publishing; places by hand (manual mode); recalculate; publish. */
export function ResultsTab({ contest: c }: { contest: AdminContest }) {
  const judging = c.status === "judging";
  const finished = c.status === "finished";
  const preview = useAdminContestResults(c.id, true);
  const recalc = useRecalculateContest();
  const publish = usePublishResults();
  const [confirm, setConfirm] = useState(false);

  return (
    <div className="flex flex-col gap-5">
      {finished && c.results_published_at ? (
        <FormAlert tone="success">
          {t.published.replace("{date}", formatBishkekDateTime(c.results_published_at))}
        </FormAlert>
      ) : !judging ? (
        <p className="rounded-[12px] border border-border bg-secondary px-4 py-3 text-[14px] text-foreground">
          {t.notYet}
        </p>
      ) : null}

      <Card
        title={finished ? ct.detail.tabs.results : t.preview}
        hint={finished ? undefined : t.previewHint}
        actions={
          !finished ? (
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={recalc.isPending || c.status === "cancelled"}
                onClick={() => void withToast(recalc.mutateAsync(c.id), t.recalculated)}
                className={button.outline}
              >
                {recalc.isPending ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Calculator className="h-4 w-4" />
                )}
                {t.recalculate}
              </button>
              <button
                type="button"
                disabled={!judging || !preview.data || preview.data.results.length === 0}
                onClick={() => setConfirm(true)}
                className={button.primary}
              >
                <Trophy className="h-4 w-4" />
                {t.publish}
              </button>
            </div>
          ) : undefined
        }
      >
        {preview.isPending ? (
          <ListSkeleton count={2} thumb={false} />
        ) : preview.isError ? (
          <FormAlert>{contestErrorMessage(preview.error, "ru")}</FormAlert>
        ) : (
          <ResultsTable results={preview.data} />
        )}
      </Card>

      {judging && c.winner_mode === "manual" ? <ManualPlaces contest={c} /> : null}

      <ConfirmDialog
        open={confirm}
        title={t.publishTitle}
        text={t.publishText}
        confirmLabel={t.publish}
        onClose={() => setConfirm(false)}
        onConfirm={async () => {
          await publish.mutateAsync(c.id);
          toast.success(t.publishedToast);
        }}
      >
        {preview.data ? <Podium results={preview.data} /> : null}
      </ConfirmDialog>
    </div>
  );
}

function ResultsTable({ results }: { results: AdminContestResults }) {
  return (
    <div className={table.wrap}>
      <table className={table.table}>
        <thead>
          <tr>
            <th className={table.th}>{t.columns.place}</th>
            <th className={table.th}>{t.columns.entry}</th>
            <th className={cn(table.th, "text-right")}>{t.columns.likes}</th>
            <th className={cn(table.th, "text-right")}>{t.columns.comments}</th>
            <th className={cn(table.th, "text-right")}>{t.columns.jury}</th>
            <th className={cn(table.th, "text-right")}>{t.columns.score}</th>
          </tr>
        </thead>
        <tbody>
          {results.results.length === 0 ? (
            <TableMessage colSpan={6}>{t.none}</TableMessage>
          ) : (
            results.results.map((r) => (
              <tr key={r.entry_id} className={table.row}>
                <td className={cn(table.td, "whitespace-nowrap font-semibold")}>
                  {r.place ? (
                    <span className="inline-flex items-center gap-1.5">
                      <Trophy className="h-4 w-4 text-rating" />
                      {t.placeN.replace("{n}", String(r.place))}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1.5 text-primary">
                      <Award className="h-4 w-4" />
                      {t.audience}
                    </span>
                  )}
                </td>
                <td className={table.td}>
                  <p className="font-semibold text-foreground">{r.title || ct.untitled}</p>
                  <p className="text-[13px] text-muted-foreground">{r.author_name || ct.noName}</p>
                </td>
                <td className={cn(table.td, "text-right tabular-nums")}>{r.likes_count}</td>
                <td className={cn(table.td, "text-right tabular-nums")}>
                  {r.counted_comments_count}
                </td>
                <td className={cn(table.td, "text-right tabular-nums")}>
                  {formatScore(r.jury_score)}
                </td>
                <td className={cn(table.td, "text-right font-semibold tabular-nums")}>
                  {formatScore(r.score)}
                </td>
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/** The final podium in the publish confirmation. */
function Podium({ results }: { results: AdminContestResults }) {
  return (
    <div className="rounded-[12px] border border-border bg-muted/40 p-3">
      <p className="mb-2 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
        {t.podium}
      </p>
      <ol className="flex flex-col gap-1.5 text-[14px]">
        {results.results.map((r) => (
          <li key={r.entry_id} className="flex items-center gap-2">
            {r.place ? (
              <Trophy className="h-4 w-4 shrink-0 text-rating" />
            ) : (
              <Award className="h-4 w-4 shrink-0 text-primary" />
            )}
            <span className="font-semibold">
              {r.place ? t.placeN.replace("{n}", String(r.place)) : t.audience}:
            </span>
            <span className="truncate">
              {r.title || ct.untitled} — {r.author_name || ct.noName}
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

/** winner_mode = manual: a place per entry and the audience award. */
function ManualPlaces({ contest: c }: { contest: AdminContest }) {
  const entries = useAdminContestEntries(c.id);
  const save = useSetPlaces();
  const approved = useMemo(
    () => (entries.data ?? []).filter((e) => e.status === "approved"),
    [entries.data],
  );
  const [places, setPlaces] = useState<Record<string, string>>({});
  const [audience, setAudience] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setPlaces(
      Object.fromEntries(approved.filter((e) => e.place).map((e) => [e.id, String(e.place)])),
    );
    setAudience(approved.find((e) => e.is_audience_award)?.id ?? "");
  }, [approved]);

  const submit = () => {
    const chosen = Object.entries(places).filter(([, p]) => p);
    const values = chosen.map(([, p]) => p);
    if (new Set(values).size !== values.length) return setError(t.placesDuplicate);
    setError(null);
    void withToast(
      save.mutateAsync({
        id: c.id,
        places: chosen.map(([entry_id, p]) => ({ entry_id, place: Number(p) })),
        audience: audience || null,
      }),
      t.placesSaved,
    );
  };

  const options = Array.from({ length: c.prize_places }, (_, i) => String(i + 1));

  return (
    <Card title={t.manualTitle} hint={t.manualHint}>
      {entries.isPending ? (
        <ListSkeleton count={1} thumb={false} />
      ) : (
        <ul className="flex flex-col divide-y divide-border">
          {approved.map((e) => (
            <li key={e.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
              <div className="min-w-0 text-[14px]">
                <p className="font-semibold text-foreground">{e.title || ct.untitled}</p>
                <p className="text-[13px] text-muted-foreground">
                  {e.author.name || ct.noName} · {formatScore(e.score)}
                </p>
              </div>
              <select
                aria-label={`${t.columns.place}: ${e.title || ct.untitled}`}
                value={places[e.id] ?? ""}
                onChange={(ev) => setPlaces((p) => ({ ...p, [e.id]: ev.target.value }))}
                className={cn(inputClass, "w-40")}
              >
                <option value="">{t.noPlace}</option>
                {options.map((p) => (
                  <option key={p} value={p}>
                    {t.placeN.replace("{n}", p)}
                  </option>
                ))}
              </select>
            </li>
          ))}
        </ul>
      )}
      {c.audience_award ? (
        <label className="flex flex-col gap-1.5">
          <span className="text-[13px] font-semibold text-foreground">{t.audienceSelect}</span>
          <select
            value={audience}
            onChange={(e) => setAudience(e.target.value)}
            className={cn(inputClass, "max-w-md")}
          >
            <option value="">{t.audienceAuto}</option>
            {approved
              .filter((e) => !places[e.id])
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {e.title || ct.untitled} — {e.author.name || ct.noName}
                </option>
              ))}
          </select>
        </label>
      ) : null}
      {error ? <FormAlert>{error}</FormAlert> : null}
      <div>
        <button type="button" onClick={submit} disabled={save.isPending} className={button.primary}>
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {t.savePlaces}
        </button>
      </div>
    </Card>
  );
}
