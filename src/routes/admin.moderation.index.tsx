import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { ClipboardCheck } from "lucide-react";
import {
  AdminPageHeader,
  Pager,
  Tag,
  TableMessage,
  Thumb,
  table,
} from "@/components/admin/AdminUi";
import { ErrorBlock } from "@/components/LoadingBlock";
import staffTexts from "@/i18n/staffTexts";
import {
  formatDateTime,
  PAGE_SIZE,
  timeAgo,
  useAdminTours,
  useStaffQueue,
  type AdminTourRow,
} from "@/lib/admin";
import { useAuth } from "@/lib/auth";
import { formatPrice } from "@/lib/organizer";
import { cn } from "@/lib/utils";
import { TableSkeleton } from "@/components/Skeletons";
import { noindex } from "@/lib/seo";

type Search = { edited?: boolean; page?: number };

export const Route = createFileRoute("/admin/moderation/")({
  head: () => ({ meta: [noindex()] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(s["edited"] === true || s["edited"] === "true" ? { edited: true } : {}),
    ...(typeof s["page"] === "number" && s["page"] > 1 ? { page: Math.floor(s["page"]) } : {}),
  }),
  component: ModerationPage,
});

const t = staffTexts.admin.moderation;
const cols = t.columns;
const HOUR = 60 * 60 * 1000;

/** How long the tour has waited: yellow after 24 hours, red after 48. */
function waitTone(submittedAt: string, now: number): "warning" | "destructive" | null {
  const hours = (now - new Date(submittedAt).getTime()) / HOUR;
  return hours > 48 ? "destructive" : hours > 24 ? "warning" : null;
}

/** «Айгерим · 12 мин»: who is checking the tour now (docs/moderators.md). */
function claimText(row: AdminTourRow, uid: string | undefined, now: number) {
  if (!row.review_claimed_by || !row.review_claimed_at) return null;
  const minutes = Math.max(1, Math.ceil((now - new Date(row.review_claimed_at).getTime()) / 60000));
  return (row.review_claimed_by === uid ? t.claimedByYou : t.claimedBy)
    .replace("{name}", row.review_claimed_by_name ?? "")
    .replace("{minutes}", String(minutes));
}

function ModerationPage() {
  const search = Route.useSearch();
  const navigate = useNavigate();
  const uid = useAuth().user?.id;
  const page = search.page ?? 1;
  const stats = useStaffQueue().data;
  const tours = useAdminTours({
    status: "pending_review",
    ...(search.edited ? { edited: true } : {}),
    page,
  });

  const tabs = [
    { edited: false, label: t.all, count: stats?.pending_tours },
    { edited: true, label: t.edited, count: stats?.edited_tours },
  ];

  const open = (id: string) =>
    void navigate({ to: "/admin/moderation/$tourId", params: { tourId: id } });

  return (
    <div>
      <AdminPageHeader title={t.title} />

      <div
        role="tablist"
        className="mb-4 inline-flex rounded-[12px] border border-border bg-card p-1"
      >
        {tabs.map((tab) => {
          const active = !!search.edited === tab.edited;
          return (
            <Link
              key={String(tab.edited)}
              to="/admin/moderation"
              search={tab.edited ? { edited: true } : {}}
              role="tab"
              aria-selected={active}
              className={cn(
                "inline-flex h-10 items-center gap-2 rounded-[8px] px-3 lg:h-8 text-[14px] font-medium transition-colors duration-150",
                active
                  ? "bg-secondary font-semibold text-primary"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {tab.label}
              {tab.count !== undefined ? (
                <span className="tabular-nums text-[13px] opacity-80">{tab.count}</span>
              ) : null}
            </Link>
          );
        })}
      </div>

      {tours.isPending ? (
        <TableSkeleton />
      ) : tours.isError ? (
        <ErrorBlock onRetry={() => void tours.refetch()} />
      ) : tours.data.rows.length === 0 && page === 1 ? (
        <div className="flex flex-col items-start gap-3 rounded-[12px] border border-border bg-card p-6 shadow-[var(--shadow-card)]">
          <span className="flex h-10 w-10 items-center justify-center rounded-[10px] bg-secondary text-primary">
            <ClipboardCheck className="h-5 w-5" />
          </span>
          {search.edited ? (
            <p className="text-[15px] text-muted-foreground">{t.emptyEdited}</p>
          ) : (
            <div>
              <h2 className="text-[17px] font-bold text-foreground">{t.emptyTitle}</h2>
              <p className="mt-1 max-w-lg text-[14px] text-muted-foreground">{t.emptyText}</p>
            </div>
          )}
        </div>
      ) : (
        <>
          <div className={table.wrap}>
            <table className={table.table}>
              <thead>
                <tr>
                  <th className={table.th}>{cols.tour}</th>
                  <th className={table.th}>{cols.organizer}</th>
                  <th className={cn(table.th, "hidden md:table-cell")}>{cols.region}</th>
                  <th className={cn(table.th, "text-right")}>{cols.price}</th>
                  <th className={table.th}>{cols.submitted}</th>
                  <th className={table.th}>{cols.claimed}</th>
                  <th className={table.th}>{cols.kind}</th>
                </tr>
              </thead>
              <tbody>
                {tours.data.rows.length === 0 ? (
                  <TableMessage colSpan={7}>{staffTexts.admin.table.empty}</TableMessage>
                ) : (
                  tours.data.rows.map((tour) => {
                    const now = Date.now();
                    const wait = tour.submitted_at ? waitTone(tour.submitted_at, now) : null;
                    const claim = claimText(tour, uid, now);
                    return (
                      <tr
                        key={tour.id}
                        onClick={() => open(tour.id)}
                        className={cn(table.row, "cursor-pointer")}
                      >
                        <td className={table.td}>
                          <div className="flex min-w-[240px] items-center gap-3">
                            <Thumb url={tour.cover_url} />
                            <Link
                              to="/admin/moderation/$tourId"
                              params={{ tourId: tour.id }}
                              onClick={(e) => e.stopPropagation()}
                              className="line-clamp-2 font-semibold text-foreground hover:text-primary"
                            >
                              {tour.title}
                            </Link>
                          </div>
                        </td>
                        <td className={cn(table.td, "whitespace-nowrap")}>{tour.organizer_name}</td>
                        <td className={cn(table.td, "hidden text-muted-foreground md:table-cell")}>
                          {tour.regions.join(", ") || "—"}
                        </td>
                        <td className={cn(table.td, "whitespace-nowrap text-right tabular-nums")}>
                          {staffTexts.admin.tours.som.replace(
                            "{price}",
                            formatPrice(tour.price_kgs),
                          )}
                        </td>
                        <td
                          className={cn(table.td, "whitespace-nowrap text-muted-foreground")}
                          title={tour.submitted_at ? formatDateTime(tour.submitted_at) : undefined}
                          data-wait={wait ?? undefined}
                        >
                          {!tour.submitted_at ? (
                            "—"
                          ) : wait ? (
                            <Tag tone={wait}>
                              {timeAgo(tour.submitted_at)}
                              <span className="sr-only">
                                {" "}
                                {wait === "destructive" ? t.waitingTooLong : t.waitingLong}
                              </span>
                            </Tag>
                          ) : (
                            timeAgo(tour.submitted_at)
                          )}
                        </td>
                        <td
                          className={cn(
                            table.td,
                            "whitespace-nowrap",
                            claim ? "font-medium text-foreground" : "text-muted-foreground",
                          )}
                          title={
                            tour.review_claimed_at
                              ? formatDateTime(tour.review_claimed_at)
                              : undefined
                          }
                        >
                          {claim ?? "—"}
                        </td>
                        <td className={table.td}>
                          {tour.edited_after_review ? (
                            <Tag tone="warning">{t.kindEdited}</Tag>
                          ) : (
                            <Tag>{t.kindNew}</Tag>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          <Pager
            page={page}
            total={tours.data.total}
            pageSize={PAGE_SIZE}
            rows={tours.data.rows.length}
            onPage={(p) =>
              void navigate({
                to: "/admin/moderation",
                search: {
                  ...(search.edited ? { edited: true } : {}),
                  ...(p > 1 ? { page: p } : {}),
                },
              })
            }
          />
        </>
      )}
    </div>
  );
}
