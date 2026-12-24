import { createFileRoute, Link } from "@tanstack/react-router";
import { Eye, EyeOff, Loader2, Trash2 } from "lucide-react";
import { useState } from "react";
import {
  AdminPageHeader,
  FilterBar,
  Pager,
  SearchField,
  SelectField,
  TableMessage,
  Tag,
  Thumb,
  TourStatusBadge,
  table,
} from "@/components/admin/AdminUi";
import { DeleteTourDialog, HideTourDialog } from "@/components/admin/TourDialogs";
import { ErrorBlock } from "@/components/LoadingBlock";
import staffTexts from "@/i18n/staffTexts";
import {
  adminErrorMessage,
  canShowTour,
  formatDate,
  formatDateTime,
  PAGE_SIZE,
  useAdminOrganizers,
  useAdminTours,
  useSetTourHidden,
  type AdminTourRow,
} from "@/lib/admin";
import { useAuth } from "@/lib/auth";
import { formatPrice, useRegions } from "@/lib/organizer";
import { isAdminProfile } from "@/lib/staff";
import { cn } from "@/lib/utils";
import { TableSkeleton } from "@/components/Skeletons";
import { noindex } from "@/lib/seo";
import { ADMIN_TOUR_STATUSES, type AdminTourStatus } from "@/lib/adminLists";

type Search = {
  q?: string;
  status?: AdminTourStatus;
  region?: string;
  organizer?: string;
  edited?: boolean;
  page?: number;
};

export const Route = createFileRoute("/admin/tours/")({
  head: () => ({ meta: [noindex()] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(typeof s["q"] === "string" && s["q"] ? { q: s["q"] } : {}),
    ...(ADMIN_TOUR_STATUSES.includes(s["status"] as AdminTourStatus)
      ? { status: s["status"] as AdminTourStatus }
      : {}),
    ...(typeof s["region"] === "string" && s["region"] ? { region: s["region"] } : {}),
    ...(typeof s["organizer"] === "string" && s["organizer"] ? { organizer: s["organizer"] } : {}),
    ...(s["edited"] === true || s["edited"] === "true" ? { edited: true } : {}),
    ...(typeof s["page"] === "number" && s["page"] > 1 ? { page: Math.floor(s["page"]) } : {}),
  }),
  component: ToursPage,
});

const t = staffTexts.admin.tours;
const cols = t.columns;

type TourRef = { id: string; title: string };

function ToursPage() {
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const page = search.page ?? 1;
  const tours = useAdminTours(search);
  const regions = useRegions();
  const organizers = useAdminOrganizers();
  const show = useSetTourHidden();
  const [toHide, setToHide] = useState<TourRef | null>(null);
  const [toDelete, setToDelete] = useState<TourRef | null>(null);
  const canDelete = isAdminProfile(useAuth().profile);
  const [error, setError] = useState<string | null>(null);

  const set = (patch: Partial<Record<keyof Search, string | number | boolean | undefined>>) =>
    void navigate({
      search: (prev) => {
        const merged = { ...prev, page: undefined, ...patch };
        const next: Search = {};
        if (merged.q) next.q = String(merged.q);
        if (merged.status) next.status = merged.status as AdminTourStatus;
        if (merged.region) next.region = String(merged.region);
        if (merged.organizer) next.organizer = String(merged.organizer);
        if (merged.edited) next.edited = true;
        if (typeof merged.page === "number" && merged.page > 1) next.page = merged.page;
        return next;
      },
      replace: true,
    });

  const showAgain = (tour: AdminTourRow) => {
    setError(null);
    show.mutate({ id: tour.id, hidden: false }, { onError: (e) => setError(adminErrorMessage(e)) });
  };

  const filtered = !!(
    search.q ||
    search.status ||
    search.region ||
    search.organizer ||
    search.edited
  );

  return (
    <div>
      <AdminPageHeader title={t.title} count={tours.data?.total} />

      <FilterBar>
        <SearchField
          value={search.q ?? ""}
          onChange={(q) => set({ q })}
          placeholder={t.search}
          className="w-full sm:w-64"
        />
        <SelectField
          label={cols.status}
          value={search.status}
          onChange={(status) => set({ status })}
          allLabel={t.allStatuses}
          options={ADMIN_TOUR_STATUSES.map((s) => ({
            value: s,
            label: staffTexts.admin.tourStatuses[s],
          }))}
          className="w-[calc(50%-4px)] sm:w-44"
        />
        <SelectField
          label={cols.region}
          value={search.region}
          onChange={(region) => set({ region })}
          allLabel={t.allRegions}
          options={(regions.data ?? []).map((r) => ({ value: r.id, label: r.name_ru }))}
          className="w-[calc(50%-4px)] sm:w-56"
        />
        <SelectField
          label={cols.organizer}
          value={search.organizer}
          onChange={(organizer) => set({ organizer })}
          allLabel={t.allOrganizers}
          options={(organizers.data ?? []).map((o) => ({ value: o.id, label: o.display_name }))}
          className="w-full sm:w-56"
        />
        <label className="inline-flex h-10 cursor-pointer items-center gap-2 text-[14px] font-medium text-foreground">
          <input
            type="checkbox"
            checked={!!search.edited}
            onChange={(e) => set({ edited: e.target.checked || undefined })}
            className="h-4 w-4 accent-primary"
          />
          {t.editedOnly}
        </label>
        {filtered ? (
          <button
            type="button"
            onClick={() => void navigate({ search: {}, replace: true })}
            className="h-11 lg:h-10 px-2 text-[14px] font-semibold text-primary hover:underline"
          >
            {staffTexts.admin.table.reset}
          </button>
        ) : null}
      </FilterBar>

      {error ? (
        <p role="alert" className="mb-3 text-[14px] text-destructive">
          {error}
        </p>
      ) : null}

      {tours.isPending ? (
        <TableSkeleton />
      ) : tours.isError ? (
        <ErrorBlock onRetry={() => void tours.refetch()} />
      ) : (
        <>
          <div className={cn(table.wrap, tours.isPlaceholderData && "opacity-60")}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>{cols.tour}</th>
                  <th className={cn(table.th, "hidden md:table-cell")}>
                    {cols.organizer} / {cols.region}
                  </th>
                  <th className={table.th}>{cols.status}</th>
                  <th className={cn(table.th, "hidden text-right lg:table-cell")}>{cols.price}</th>
                  <th className={cn(table.th, "hidden lg:table-cell")}>{cols.updated}</th>
                  <th className={cn(table.th, "text-right")}>{cols.actions}</th>
                </tr>
              </thead>
              <tbody>
                {tours.data.rows.length === 0 ? (
                  <TableMessage colSpan={6}>
                    {staffTexts.admin.table.empty}
                    {page > 1 ? (
                      <button
                        type="button"
                        onClick={() => set({})}
                        className="ml-2 font-semibold text-primary hover:underline"
                      >
                        {staffTexts.admin.table.firstPage}
                      </button>
                    ) : null}
                  </TableMessage>
                ) : (
                  tours.data.rows.map((tour) => (
                    <TourRow
                      key={tour.id}
                      tour={tour}
                      busy={show.isPending && show.variables?.id === tour.id}
                      onHide={() => setToHide(tour)}
                      onShow={() => showAgain(tour)}
                      onDelete={canDelete ? () => setToDelete(tour) : undefined}
                    />
                  ))
                )}
              </tbody>
            </table>
          </div>
          <Pager
            page={page}
            total={tours.data.total}
            pageSize={PAGE_SIZE}
            rows={tours.data.rows.length}
            onPage={(p) => set({ page: p })}
          />
        </>
      )}

      <HideTourDialog tour={toHide} onClose={() => setToHide(null)} />
      <DeleteTourDialog tour={toDelete} onClose={() => setToDelete(null)} />
    </div>
  );
}

const iconButton =
  "inline-flex h-11 w-11 items-center lg:h-8 lg:w-8 justify-center rounded-[8px] transition-colors duration-150 disabled:opacity-40";

function TourRow({
  tour,
  busy,
  onHide,
  onShow,
  onDelete,
}: {
  tour: AdminTourRow;
  busy: boolean;
  onHide: () => void;
  onShow: () => void;
  /** Absent for moderators: deleting stays with the admin (docs/moderators.md). */
  onDelete: (() => void) | undefined;
}) {
  const status: AdminTourStatus = tour.deleted_at ? "deleted" : (tour.status as AdminTourStatus);
  return (
    <tr className={table.row}>
      <td className={table.td}>
        <div className="flex min-w-[240px] items-center gap-3">
          <Thumb url={tour.cover_url} />
          <div className="min-w-0">
            <Link
              to="/admin/tours/$tourId"
              params={{ tourId: tour.id }}
              className="line-clamp-2 font-semibold text-foreground hover:text-primary"
            >
              {tour.title}
            </Link>
            <p className="text-[13px] text-muted-foreground md:hidden">
              {[tour.organizer_name, ...tour.regions].join(" · ")}
            </p>
            {tour.edited_after_review || tour.admin_hidden_reason || !tour.organizer_active ? (
              <div className="mt-1 flex flex-wrap gap-1">
                {tour.edited_after_review ? <Tag tone="warning">{t.edited}</Tag> : null}
                {tour.admin_hidden_reason ? <Tag tone="destructive">{t.hiddenByAdmin}</Tag> : null}
                {!tour.organizer_active ? <Tag>{t.organizerInactive}</Tag> : null}
              </div>
            ) : null}
          </div>
        </div>
      </td>
      <td className={cn(table.td, "hidden md:table-cell")}>
        <p className="whitespace-nowrap">{tour.organizer_name}</p>
        {tour.regions.length > 0 ? (
          <p className="text-[13px] text-muted-foreground">{tour.regions.join(", ")}</p>
        ) : null}
      </td>
      <td className={table.td}>
        <TourStatusBadge status={status} />
      </td>
      <td
        className={cn(table.td, "hidden whitespace-nowrap text-right tabular-nums lg:table-cell")}
      >
        {t.som.replace("{price}", formatPrice(tour.price_kgs))}
      </td>
      <td
        className={cn(table.td, "hidden whitespace-nowrap text-muted-foreground lg:table-cell")}
        title={formatDateTime(tour.deleted_at ?? tour.updated_at)}
      >
        {formatDate(tour.deleted_at ?? tour.updated_at)}
      </td>
      <td className={cn(table.td, "whitespace-nowrap text-right")}>
        <div className="inline-flex items-center gap-0.5">
          <Link
            to="/admin/tours/$tourId"
            params={{ tourId: tour.id }}
            aria-label={t.view}
            title={t.view}
            className={cn(
              iconButton,
              "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            <Eye className="h-4 w-4" />
          </Link>
          {status === "published" ? (
            <button
              type="button"
              onClick={onHide}
              aria-label={t.hide}
              title={t.hide}
              className={cn(
                iconButton,
                "text-muted-foreground hover:bg-secondary hover:text-foreground",
              )}
            >
              <EyeOff className="h-4 w-4" />
            </button>
          ) : canShowTour(tour) ? (
            <button
              type="button"
              onClick={onShow}
              disabled={busy}
              className="inline-flex h-11 items-center gap-1.5 rounded-[8px] px-2 lg:h-8 text-[13px] font-semibold text-primary transition-colors duration-150 hover:bg-secondary disabled:opacity-40"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              {t.show}
            </button>
          ) : null}
          {status !== "deleted" && onDelete ? (
            <button
              type="button"
              onClick={onDelete}
              aria-label={t.delete}
              title={t.delete}
              className={cn(iconButton, "text-destructive hover:bg-destructive/5")}
            >
              <Trash2 className="h-4 w-4" />
            </button>
          ) : null}
        </div>
      </td>
    </tr>
  );
}
