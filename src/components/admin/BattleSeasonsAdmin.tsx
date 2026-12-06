import { Download, Pencil, Plus, RotateCcw } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  AdminPageHeader,
  dialogButton,
  dialogField,
  rowButton,
  table,
  TableMessage,
  Tag,
} from "@/components/admin/AdminUi";
import { XpTabs } from "@/components/admin/xp/XpStaff";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { put } from "@/components/xp/text";
import { formatNumberIn } from "@/i18n";
import { dbErrorMessage } from "@/i18n/errors";
import ru from "@/i18n/ru";
import {
  battleDate,
  bishkekDate,
  bishkekMidnight,
  nextQuarterStart,
  useAdminSeasons,
  useRecalcSeason,
  useSaveSeason,
  type AdminSeason,
} from "@/lib/battle";
import { cn } from "@/lib/utils";
import { drawSeasonResultImage, xpImageFile, type XpImageFormat } from "@/lib/xpImage";

const t = ru.admin.xpSeasons;
const errorOf = (e: unknown) => dbErrorMessage(e, "ru", t.errors, t.failed);

type Draft = {
  id: string | null;
  ru: string;
  en: string;
  ky: string;
  starts: string;
  ends: string;
  started: boolean;
};

/** A new season: the next quarter, «Весна 2027» in three languages. */
function newDraft(seasons: AdminSeason[]): Draft {
  const last = seasons[0];
  // After the last season, from the first midnight at or after its end.
  const from =
    last && Date.parse(last.ends_at) > Date.now()
      ? new Date(Date.parse(last.ends_at) + 86_400_000 - 1)
      : nextQuarterStart();
  const start = bishkekDate(from.toISOString());
  const [y, m] = start.split("-").map(Number) as [number, number];
  const q = Math.floor((m - 1) / 3);
  const endY = q === 3 ? y + 1 : y;
  const endM = q === 3 ? 1 : (q + 1) * 3 + 1;
  return {
    id: null,
    ru: `${t.quarter[q]} ${y}`,
    en: `${t.quarterEn[q]} ${y}`,
    ky: `${t.quarterKy[q]} ${y}`,
    starts: start,
    ends: `${endY}-${String(endM).padStart(2, "0")}-01`,
    started: false,
  };
}

function editDraft(s: AdminSeason): Draft {
  return {
    id: s.id,
    ru: s.names.ru,
    en: s.names.en,
    ky: s.names.ky,
    starts: bishkekDate(s.starts_at),
    ends: bishkekDate(s.ends_at),
    started: s.status !== "upcoming",
  };
}

const STATUS_TONE = { upcoming: "warning", active: "success", finished: "muted" } as const;

/**
 * /admin/xp/seasons (docs/battle.md, spec 11.3): the seasons of «Батл
 * областей» — create and edit (dates are midnights in Bishkek), the results
 * of a closed one, a recount within 7 days, and «Скачать» — the picture of
 * the results for Tourricon's social pages (1080×1920 and 1200×630).
 */
export function BattleSeasonsAdmin() {
  const seasons = useAdminSeasons();
  const save = useSaveSeason();
  const recalc = useRecalcSeason();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [recount, setRecount] = useState<AdminSeason | null>(null);
  const [drawing, setDrawing] = useState<string | null>(null);

  const list = seasons.data ?? [];

  const submit = () => {
    if (!draft) return;
    save.mutate(
      {
        id: draft.id,
        names: { ru: draft.ru.trim(), en: draft.en.trim(), ky: draft.ky.trim() },
        startsAt: bishkekMidnight(draft.starts),
        endsAt: bishkekMidnight(draft.ends),
      },
      {
        onSuccess: () => {
          toast.success(t.saved);
          setDraft(null);
        },
        onError: (e) => toast.error(errorOf(e)),
      },
    );
  };

  const download = async (s: AdminSeason, format: XpImageFormat) => {
    setDrawing(`${s.id}:${format}`);
    try {
      const blob = await drawSeasonResultImage({
        format,
        lang: "ru",
        seasonName: s.names.ru,
        places: s.results.map((r) => ({ regionName: r.names.ru, points: r.points })),
      });
      const file = xpImageFile(blob, "season", s.names.ru, format);
      const a = document.createElement("a");
      a.href = URL.createObjectURL(file);
      a.download = file.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch {
      toast.error(t.downloadFailed);
    } finally {
      setDrawing(null);
    }
  };

  return (
    <div data-testid="admin-battle-seasons">
      <XpTabs active="seasons" />
      <AdminPageHeader title={t.title} count={seasons.data ? list.length : undefined}>
        <button
          type="button"
          className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
          onClick={() => setDraft(newDraft(list))}
          disabled={!seasons.data}
          data-testid="season-new"
        >
          <Plus className="h-4 w-4" />
          {t.create}
        </button>
      </AdminPageHeader>
      <p className="-mt-2 mb-4 max-w-[760px] text-[14px] text-muted-foreground">{t.lead}</p>

      {draft && (
        <form
          className="mb-5 flex max-w-[760px] flex-col gap-3 rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)]"
          data-testid="season-form"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <p className="text-[15px] font-semibold text-foreground">{t.names}</p>
          <div className="grid gap-3 sm:grid-cols-3">
            {(["ru", "en", "ky"] as const).map((l) => (
              <label key={l} className="flex flex-col gap-1 text-[13px] text-muted-foreground">
                {l === "ru" ? t.nameRu : l === "en" ? t.nameEn : t.nameKy}
                <input
                  value={draft[l]}
                  maxLength={60}
                  disabled={draft.started}
                  required={l === "ru"}
                  onChange={(e) => setDraft({ ...draft, [l]: e.target.value })}
                  className={dialogField}
                  data-testid={`season-name-${l}`}
                />
              </label>
            ))}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-[13px] text-muted-foreground">
              {t.starts}
              <input
                type="date"
                value={draft.starts}
                disabled={draft.started}
                required
                onChange={(e) => setDraft({ ...draft, starts: e.target.value })}
                className={dialogField}
                data-testid="season-starts"
              />
            </label>
            <label className="flex flex-col gap-1 text-[13px] text-muted-foreground">
              {t.ends}
              <input
                type="date"
                value={draft.ends}
                required
                onChange={(e) => setDraft({ ...draft, ends: e.target.value })}
                className={dialogField}
                data-testid="season-ends"
              />
            </label>
          </div>
          <p className="text-[13px] text-muted-foreground">
            {draft.started ? t.startedHint : t.datesHint}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              className={cn(dialogButton, "border border-border text-foreground hover:bg-muted")}
              onClick={() => setDraft(null)}
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={save.isPending}
              className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
              data-testid="season-save"
            >
              {t.save}
            </button>
          </div>
        </form>
      )}

      <div className={table.wrap}>
        <table className={table.table}>
          <thead>
            <tr>
              <th className={table.th}>{t.cols.name}</th>
              <th className={table.th}>{t.cols.dates}</th>
              <th className={table.th}>{t.cols.status}</th>
              <th className={table.th}>{t.cols.participants}</th>
              <th className={table.th}>{t.cols.results}</th>
              <th className={table.th} />
            </tr>
          </thead>
          <tbody>
            {seasons.isPending ? (
              <TableMessage colSpan={6}>…</TableMessage>
            ) : seasons.isError ? (
              <TableMessage colSpan={6}>{t.loadFailed}</TableMessage>
            ) : list.length === 0 ? (
              <TableMessage colSpan={6}>{t.empty}</TableMessage>
            ) : (
              list.map((s) => {
                const canRecalc =
                  s.status === "finished" &&
                  !!s.recalc_until &&
                  Date.parse(s.recalc_until) > Date.now();
                return (
                  <tr key={s.id} className={table.row} data-season={s.names.ru}>
                    <td className={cn(table.td, "font-semibold text-foreground")}>{s.names.ru}</td>
                    <td className={cn(table.td, "whitespace-nowrap text-muted-foreground")}>
                      {battleDate("ru", s.starts_at)} — {battleDate("ru", s.ends_at)}
                    </td>
                    <td className={table.td}>
                      <Tag tone={STATUS_TONE[s.status]}>{t.status[s.status]}</Tag>
                    </td>
                    <td className={cn(table.td, "tabular-nums")}>
                      {formatNumberIn("ru", s.participants)}
                    </td>
                    <td className={cn(table.td, "text-[13px]")}>
                      {s.results.length === 0 ? (
                        <span className="text-muted-foreground">{t.noResults}</span>
                      ) : (
                        <ol className="flex flex-col">
                          {s.results.slice(0, 3).map((r) => (
                            <li key={r.region}>
                              {r.place}. {r.names.ru} · {formatNumberIn("ru", r.points)}
                            </li>
                          ))}
                        </ol>
                      )}
                      {canRecalc && s.recalc_until && (
                        <p className="mt-1 text-muted-foreground">
                          {put(t.recalcUntil, "date", battleDate("ru", s.recalc_until))}
                        </p>
                      )}
                    </td>
                    <td className={cn(table.td, "whitespace-nowrap text-right")}>
                      <div className="flex flex-wrap justify-end gap-1">
                        {s.status !== "finished" && (
                          <button
                            type="button"
                            className={cn(rowButton, "text-primary hover:bg-secondary")}
                            onClick={() => setDraft(editDraft(s))}
                          >
                            <Pencil className="h-4 w-4" />
                            {t.edit}
                          </button>
                        )}
                        {canRecalc && (
                          <button
                            type="button"
                            className={cn(rowButton, "text-primary hover:bg-secondary")}
                            onClick={() => setRecount(s)}
                            data-testid="season-recalc"
                          >
                            <RotateCcw className="h-4 w-4" />
                            {t.recalc}
                          </button>
                        )}
                        {s.results.length > 0 &&
                          (["story", "og"] as const).map((f) => (
                            <button
                              key={f}
                              type="button"
                              disabled={drawing !== null}
                              className={cn(rowButton, "text-primary hover:bg-secondary")}
                              onClick={() => void download(s, f)}
                              data-testid={`season-download-${f}`}
                            >
                              <Download className="h-4 w-4" />
                              {t.download} · {f === "story" ? t.downloadStory : t.downloadOg}
                            </button>
                          ))}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <AlertDialog open={!!recount} onOpenChange={(open) => !open && setRecount(null)}>
        <AlertDialogContent>
          <AlertDialogTitle>{t.recalc}</AlertDialogTitle>
          <AlertDialogDescription>{t.recalcConfirm}</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
            <AlertDialogAction
              data-testid="season-recalc-confirm"
              onClick={() =>
                recount &&
                recalc.mutate(recount.id, {
                  onSuccess: () => toast.success(t.recalcDone),
                  onError: (e) => toast.error(errorOf(e)),
                })
              }
            >
              {t.recalc}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
