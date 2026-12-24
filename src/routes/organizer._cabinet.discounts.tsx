import { createFileRoute } from "@tanstack/react-router";
import { Loader2, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { LeagueBadge } from "@/components/xp/LeagueBadge";
import { put } from "@/components/xp/text";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import {
  DISCOUNT_LEAGUES,
  MAX_DISCOUNT_PERCENT,
  useDeleteLeagueDiscount,
  useMyLeagueDiscounts,
  useSaveLeagueDiscount,
  type OrganizerLeagueDiscount,
} from "@/lib/leagueRewards";
import type { LeagueCode } from "@/lib/leagues";
import { formatPrice, useMyOrganizer, useOrganizerTours } from "@/lib/organizer";
import { staffHead } from "@/lib/seo";
import { useFlag } from "@/lib/siteFlags";

const t = staffTexts.leagueDiscounts;

/*
 * «Скидки по лигам» of the organizer's cabinet (docs/xp.md, «Награды»; spec
 * 10.2): a discount for every tour and discounts for single tours, from a
 * league (Gold and up) by 1–30%. The tour page shows it, the booking keeps a
 * snapshot. Behind the flag league_discounts. Russian, like the cabinet.
 */
export const Route = createFileRoute("/organizer/_cabinet/discounts")({
  head: staffHead((s) => `${s.leagueDiscounts.seoTitle} — Tourricon`),
  component: DiscountsPage,
});

const errorMessage = (e: unknown) => errorText(e) || ru.auth.errors.generic;

const field =
  "h-11 w-full rounded-[12px] border border-border bg-card px-3 text-[15px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary";

function DiscountsPage() {
  const on = useFlag("league_discounts");
  return (
    <div className="flex flex-col gap-6">
      <h1 className="h2-display text-foreground">{t.title}</h1>
      {on ? <Discounts /> : <p className="text-[15px] text-muted-foreground">{t.off}</p>}
    </div>
  );
}

function Discounts() {
  const organizer = useMyOrganizer().data;
  const tours = useOrganizerTours(organizer?.id).data ?? [];
  const list = useMyLeagueDiscounts();
  const [deleting, setDeleting] = useState<OrganizerLeagueDiscount | null>(null);
  const del = useDeleteLeagueDiscount();

  if (list.isPending) return <ListSkeleton />;
  if (list.isError) return <ErrorBlock onRetry={() => void list.refetch()} />;

  const all = list.data.find((d) => d.tour_id === null) ?? null;
  const own = list.data.filter((d) => d.tour_id !== null);
  // A free tour has nothing to discount (organizer_save_league_discount refuses it).
  const published = tours.filter((x) => x.status === "published" && x.price_kgs > 0);
  const free = published.filter((x) => !own.some((d) => d.tour_id === x.id));
  const samplePrice = published[0]?.price_kgs ?? 10000;

  return (
    <>
      <div className="flex flex-col gap-2 text-[15px] text-muted-foreground">
        <p>{t.intro}</p>
        <ul className="list-disc pl-5">
          {t.rules.map((r) => (
            <li key={r}>{r}</li>
          ))}
        </ul>
      </div>

      <section className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]">
        <div>
          <h2 className="text-[18px] font-bold text-foreground">{t.allTours}</h2>
          <p className="text-[14px] text-muted-foreground">{t.allToursHint}</p>
        </div>
        <DiscountForm
          key={all?.id ?? "new-all"}
          tourId={null}
          current={all}
          samplePrice={samplePrice}
          onDelete={all ? () => setDeleting(all) : undefined}
          testId="discount-all"
        />
      </section>

      <section className="flex flex-col gap-3">
        <div>
          <h2 className="text-[18px] font-bold text-foreground">{t.add}</h2>
          <p className="text-[14px] text-muted-foreground">{t.tourOwn}</p>
        </div>
        {own.map((d) => (
          <div
            key={d.id}
            data-testid="discount-tour"
            className="flex flex-col gap-3 rounded-[16px] border border-border bg-card p-5"
          >
            <p className="text-[16px] font-semibold text-foreground">{d.tour_title}</p>
            <DiscountForm
              tourId={d.tour_id}
              current={d}
              samplePrice={d.price_kgs ?? samplePrice}
              onDelete={() => setDeleting(d)}
            />
          </div>
        ))}
        {published.length === 0 ? (
          <p className="text-[14px] text-muted-foreground">{t.noTours}</p>
        ) : free.length ? (
          <NewTourDiscount tours={free} />
        ) : null}
      </section>

      <AlertDialog open={!!deleting} onOpenChange={(open) => (open ? null : setDeleting(null))}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t.deleteTitle}</AlertDialogTitle>
            <AlertDialogDescription>{t.deleteText}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t.cancel}</AlertDialogCancel>
            <button
              type="button"
              disabled={del.isPending}
              className="inline-flex h-10 disabled:opacity-60 items-center justify-center rounded-[10px] bg-destructive px-4 text-[14px] font-semibold text-destructive-foreground"
              onClick={() =>
                deleting &&
                del.mutate(deleting.id, {
                  onSuccess: () => {
                    toast.success(t.deleted);
                    setDeleting(null);
                  },
                  onError: (e) => toast.error(errorMessage(e)),
                })
              }
            >
              {t.delete}
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

function NewTourDiscount({ tours }: { tours: { id: string; title: string; price_kgs: number }[] }) {
  const [tourId, setTourId] = useState("");
  const tour = tours.find((x) => x.id === tourId);
  return (
    <div className="flex flex-col gap-3 rounded-[16px] border border-dashed border-border p-5">
      <label className="block">
        <span className="text-[14px] font-semibold text-foreground">{t.tour}</span>
        <select
          data-testid="discount-tour-select"
          value={tourId}
          onChange={(e) => setTourId(e.target.value)}
          className={`${field} mt-1`}
        >
          <option value="">{t.chooseTour}</option>
          {tours.map((x) => (
            <option key={x.id} value={x.id}>
              {x.title}
            </option>
          ))}
        </select>
      </label>
      {tour ? (
        <DiscountForm
          key={tour.id}
          tourId={tour.id}
          current={null}
          samplePrice={tour.price_kgs}
          onSaved={() => setTourId("")}
        />
      ) : null}
    </div>
  );
}

function DiscountForm({
  tourId,
  current,
  samplePrice,
  onDelete,
  onSaved,
  testId,
}: {
  tourId: string | null;
  current: OrganizerLeagueDiscount | null;
  samplePrice: number;
  onDelete?: (() => void) | undefined;
  onSaved?: () => void;
  testId?: string;
}) {
  const save = useSaveLeagueDiscount();
  const [league, setLeague] = useState<LeagueCode>(current?.min_league ?? "gold");
  const [percent, setPercent] = useState(String(current?.percent ?? 5));
  const n = Number(percent);
  const valid = Number.isInteger(n) && n >= 1 && n <= MAX_DISCOUNT_PERCENT;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!valid) return;
    save.mutate(
      { tourId, minLeague: league, percent: n },
      {
        onSuccess: () => {
          toast.success(t.saved);
          onSaved?.();
        },
        onError: (err) => toast.error(errorMessage(err)),
      },
    );
  };

  return (
    <form onSubmit={submit} data-testid={testId} className="flex flex-col gap-3">
      {current ? (
        <p className="flex flex-wrap items-center gap-2 text-[14px] font-semibold text-foreground">
          <LeagueBadge league={current.min_league} size="sm" />
          {put(
            put(t.summary, "percent", String(current.percent)),
            "league",
            ru.xp.leagues[current.min_league],
          )}
        </p>
      ) : null}
      <div className="grid gap-3 sm:grid-cols-[1fr_140px]">
        <label className="block">
          <span className="text-[14px] font-semibold text-foreground">{t.minLeague}</span>
          <select
            name="min_league"
            value={league}
            onChange={(e) => setLeague(e.target.value as LeagueCode)}
            className={`${field} mt-1`}
          >
            {DISCOUNT_LEAGUES.map((l) => (
              <option key={l} value={l}>
                {ru.xp.leagues[l]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-[14px] font-semibold text-foreground">{t.percent}</span>
          <input
            name="percent"
            inputMode="numeric"
            value={percent}
            onChange={(e) => setPercent(e.target.value.replace(/[^\d]/g, "").slice(0, 2))}
            aria-invalid={!valid}
            className={`${field} mt-1`}
          />
        </label>
      </div>
      <p className={valid ? "text-[13px] text-muted-foreground" : "text-[13px] text-destructive"}>
        {valid
          ? put(
              put(
                put(t.example, "price", formatPrice(samplePrice)),
                "discounted",
                formatPrice(Math.round((samplePrice * (100 - n)) / 100)),
              ),
              "league",
              ru.xp.leagues[league],
            )
          : put(t.percentHint, "max", String(MAX_DISCOUNT_PERCENT))}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={!valid || save.isPending}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
        >
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
          {t.save}
        </button>
        {onDelete ? (
          <button
            type="button"
            onClick={onDelete}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] border border-border px-4 text-[15px] font-semibold text-destructive hover:bg-secondary"
          >
            <Trash2 className="h-4 w-4" aria-hidden />
            {t.delete}
          </button>
        ) : null}
      </div>
    </form>
  );
}
