import { createFileRoute, Link } from "@tanstack/react-router";
import { Flame, Loader2, ThumbsUp, X } from "lucide-react";
import { toast } from "sonner";
import {
  AdminPageHeader,
  DateField,
  rowButton,
  table,
  TableMessage,
} from "@/components/admin/AdminUi";
import { CategoryIcon } from "@/components/home/hero/CategoryIcon";
import { ErrorBlock } from "@/components/LoadingBlock";
import { TableSkeleton } from "@/components/Skeletons";
import { Switch } from "@/components/ui/switch";
import { formatDateIn } from "@/i18n";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import {
  dayOf,
  endOfDay,
  useSetCategoryGold,
  useSetTourTopPick,
  useStaffFeatured,
  type StaffFeaturedCategory,
  type StaffTopTour,
} from "@/lib/featuredAdmin";
import { staffHead } from "@/lib/seo";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.featured;
const errorMessage = (e: unknown) => errorText(e) || ru.auth.errors.generic;

export const Route = createFileRoute("/admin/featured")({
  head: staffHead((s) => `${s.admin.featured.title} — Tourricon`),
  component: FeaturedAdminPage,
});

/** Today in Bishkek, for the date fields' minimum. */
const today = () => dayOf(new Date().toISOString());

/**
 * /admin/featured (docs/top-picks.md): golden categories, the pinned
 * «Топ-выбор» tours and the last 14 days' numbers. Admins and moderators.
 */
function FeaturedAdminPage() {
  const featured = useStaffFeatured();
  const data = featured.data;
  return (
    <div>
      <AdminPageHeader title={t.title} />
      <p className="mb-6 max-w-3xl text-[14px] text-muted-foreground">{t.hint}</p>
      {featured.isPending ? (
        <TableSkeleton />
      ) : featured.isError || !data ? (
        <ErrorBlock onRetry={() => void featured.refetch()} />
      ) : (
        <div className="flex flex-col gap-10">
          <section aria-labelledby="featured-categories">
            <h2 id="featured-categories" className="text-[18px] font-bold text-foreground">
              {t.categories.title}
            </h2>
            <p className="mb-3 mt-1 max-w-3xl text-[14px] text-muted-foreground">
              {t.categories.text}
            </p>
            <div className={table.wrap}>
              <table className={table.table}>
                <thead>
                  <tr>
                    <th className={table.th}>{t.categories.name}</th>
                    <th className={table.th}>{t.categories.gold}</th>
                    <th className={table.th}>{t.categories.until}</th>
                    <th className={table.th}>{t.categories.state}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.categories.map((c) => (
                    <CategoryRow key={c.id} category={c} />
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="featured-tours">
            <h2 id="featured-tours" className="text-[18px] font-bold text-foreground">
              {t.tours.title}
            </h2>
            <p className="mb-3 mt-1 max-w-3xl text-[14px] text-muted-foreground">{t.tours.text}</p>
            <div className={table.wrap}>
              <table className={table.table}>
                <thead>
                  <tr>
                    <th className={table.th}>{t.tours.tour}</th>
                    <th className={cn(table.th, "hidden md:table-cell")}>{t.tours.organizer}</th>
                    <th className={table.th}>{t.tours.until}</th>
                    <th className={table.th}>{t.tours.state}</th>
                    <th className={table.th}>
                      <span className="sr-only">{t.tours.remove}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {data.top_tours.length === 0 ? (
                    <TableMessage colSpan={5}>{t.tours.empty}</TableMessage>
                  ) : (
                    data.top_tours.map((tour) => <TopTourRow key={tour.id} tour={tour} />)
                  )}
                </tbody>
              </table>
            </div>
          </section>

          <section aria-labelledby="featured-popular">
            <h2 id="featured-popular" className="text-[18px] font-bold text-foreground">
              {t.popular.title}
            </h2>
            <p className="mb-3 mt-1 max-w-3xl text-[14px] text-muted-foreground">
              {t.popular.text}{" "}
              {data.stats_since
                ? t.popular.since.replace("{date}", formatDateIn("ru", data.stats_since))
                : null}
            </p>
            <div className={table.wrap}>
              <table className={table.table}>
                <thead>
                  <tr>
                    <th className={table.th}>{t.popular.tour}</th>
                    <th className={cn(table.th, "text-right")}>{t.popular.views}</th>
                    <th className={cn(table.th, "text-right")}>{t.popular.clicks}</th>
                    <th className={cn(table.th, "text-right")}>{t.popular.requests}</th>
                    <th className={cn(table.th, "text-right")}>{t.popular.likes}</th>
                    <th className={cn(table.th, "text-right")}>{t.popular.score}</th>
                  </tr>
                </thead>
                <tbody>
                  {data.popular.length === 0 ? (
                    <TableMessage colSpan={6}>{t.popular.none}</TableMessage>
                  ) : (
                    data.popular.map((p) => (
                      <tr key={p.id} className={table.row} data-testid="popular-row">
                        <td className={table.td}>
                          <Link
                            to="/admin/tours/$tourId"
                            params={{ tourId: p.id }}
                            className="font-semibold text-foreground hover:text-primary"
                          >
                            {p.title}
                          </Link>
                          {p.is_top_pick ? <TopMark /> : null}
                          {p.is_popular ? <PopularMark /> : null}
                        </td>
                        <td className={cn(table.td, "text-right tabular-nums")}>{p.views}</td>
                        <td className={cn(table.td, "text-right tabular-nums")}>{p.clicks}</td>
                        <td className={cn(table.td, "text-right tabular-nums")}>{p.requests}</td>
                        <td className={cn(table.td, "text-right tabular-nums")}>{p.likes ?? 0}</td>
                        <td className={cn(table.td, "text-right font-semibold tabular-nums")}>
                          {formatScore(p.score)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}
    </div>
  );
}

function CategoryRow({ category: c }: { category: StaffFeaturedCategory }) {
  const save = useSetCategoryGold();
  const until = dayOf(c.gold_until);
  const set = (gold: boolean, day: string | undefined) =>
    save.mutate(
      { id: c.id, gold, until: gold ? endOfDay(day) : null },
      { onError: (e) => toast.error(errorMessage(e)) },
    );
  return (
    <tr className={table.row} data-testid="gold-row" data-slug={c.slug}>
      <td className={table.td}>
        <span className="inline-flex items-center gap-2 font-semibold text-foreground">
          <CategoryIcon name={c.icon} className="h-4 w-4 text-muted-foreground" />
          {c.name}
        </span>
      </td>
      <td className={table.td}>
        <span className="inline-flex items-center gap-2">
          <Switch
            checked={c.is_gold}
            disabled={save.isPending}
            onCheckedChange={(on) => set(on, until)}
            aria-label={`${t.categories.gold}: ${c.name}`}
          />
          {save.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
          ) : null}
        </span>
      </td>
      <td className={table.td}>
        {c.is_gold ? (
          <DateField
            label={t.categories.until}
            value={until}
            onChange={(day) => set(true, day)}
            className="[&>span]:sr-only"
            min={today()}
          />
        ) : (
          <span className="text-muted-foreground">—</span>
        )}
      </td>
      <td className={table.td}>
        {c.gold_now ? (
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#9A6B00]">
            <span aria-hidden className="h-2.5 w-2.5 rounded-full bg-[#E0A526]" />
            {t.categories.on}
            {c.gold_until ? null : (
              <span className="font-normal text-muted-foreground">· {t.categories.noEnd}</span>
            )}
          </span>
        ) : c.is_gold ? (
          <span className="text-muted-foreground">{t.categories.expired}</span>
        ) : (
          <span className="text-muted-foreground">{t.categories.off}</span>
        )}
      </td>
    </tr>
  );
}

function TopTourRow({ tour }: { tour: StaffTopTour }) {
  const save = useSetTourTopPick();
  const until = dayOf(tour.top_pick_until);
  const set = (on: boolean, day: string | undefined) =>
    save.mutate(
      { id: tour.id, on, until: on ? endOfDay(day) : null },
      {
        onSuccess: () => toast.success(on ? t.saved : t.removed),
        onError: (e) => toast.error(errorMessage(e)),
      },
    );
  return (
    <tr className={table.row} data-testid="top-row">
      <td className={table.td}>
        <Link
          to="/admin/tours/$tourId"
          params={{ tourId: tour.id }}
          className="font-semibold text-foreground hover:text-primary"
        >
          {tour.title}
        </Link>
      </td>
      <td className={cn(table.td, "hidden text-muted-foreground md:table-cell")}>
        {tour.organizer}
      </td>
      <td className={table.td}>
        <DateField
          label={t.tours.until}
          value={until}
          onChange={(day) => set(true, day)}
          className="[&>span]:sr-only"
          min={today()}
        />
      </td>
      <td className={table.td}>
        {!tour.active ? (
          <span className="text-muted-foreground">{t.tours.expired}</span>
        ) : tour.visible ? (
          <TopMark label={t.tours.shown} />
        ) : (
          <span className="text-[13px] text-muted-foreground">{t.tours.notShown}</span>
        )}
      </td>
      <td className={cn(table.td, "text-right")}>
        <button
          type="button"
          onClick={() => set(false, undefined)}
          disabled={save.isPending}
          className={cn(rowButton, "text-destructive hover:bg-destructive/5")}
        >
          {save.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <X className="h-4 w-4" />
          )}
          {t.tours.remove}
        </button>
      </td>
    </tr>
  );
}

/** «Популярное» by the score (docs/top-picks.md, «👍 и Популярное»). */
function PopularMark() {
  return (
    <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-primary px-2 py-0.5 align-middle text-[12px] font-bold text-primary-foreground">
      <ThumbsUp className="h-3 w-3" aria-hidden />
      {t.popular.popular}
    </span>
  );
}

const scoreFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 1 });
const formatScore = (n: number | null | undefined) => scoreFormat.format(Number(n ?? 0));

/** The site's orange mark, small: #16191C on #F97316. */
function TopMark({ label = t.popular.topPick }: { label?: string }) {
  return (
    <span className="ml-2 inline-flex items-center gap-1 rounded-full bg-[#F97316] px-2 py-0.5 align-middle text-[12px] font-bold text-[#16191C]">
      <Flame className="h-3 w-3" aria-hidden />
      {label}
    </span>
  );
}
