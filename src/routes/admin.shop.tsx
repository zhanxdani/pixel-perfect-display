import { createFileRoute } from "@tanstack/react-router";
import { ExternalLink, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { ShopSwitchRow } from "@/components/admin/SiteSwitches";
import { useAuth } from "@/lib/auth";
import { isAdminProfile } from "@/lib/staff";
import {
  AdminPageHeader,
  rowButton,
  SelectField,
  table,
  TableMessage,
  Tag,
  Thumb,
} from "@/components/admin/AdminUi";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { CategoryDialog, ItemDialog, SellerDialog } from "@/components/admin/shop/ShopDialogs";
import {
  ApplicationsTab,
  ItemStatusTag,
  ModerationTab,
  ReviewReportsTab,
} from "@/components/admin/shop/ShopModeration";
import {
  ShopRequestNoteDialog,
  ShopRequestRow,
  type ShopRequestAction,
} from "@/components/admin/shop/ShopRequestCards";
import { ErrorBlock } from "@/components/LoadingBlock";
import { shopIcon } from "@/components/shop/shopIcons";
import { TableSkeleton } from "@/components/Skeletons";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Switch } from "@/components/ui/switch";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { formatWa } from "@/lib/contactLinks";
import { errorText } from "@/lib/errors";
import { staffHead } from "@/lib/seo";
import {
  SHOP_ON,
  shopCategoryPayload,
  shopItemPayload,
  shopSellerPayload,
  useAdminShop,
  useAdminShopRequests,
  useDeleteShop,
  useDeleteShopItem,
  useSaveShopCategory,
  useSaveShopItem,
  useSaveShopSeller,
  useSetShopRent,
  type AdminShopCategory,
  type AdminShopItem,
  type AdminShopOverview,
  type AdminShopSeller,
  type ShopApplicationStatus,
  type ShopReportStatus,
  type ShopRequestStatus,
} from "@/lib/shop";
import { useSiteFlags } from "@/lib/siteFlags";
import { cn } from "@/lib/utils";

/*
 * /admin/shop (docs/shop.md): «Всё для туристов» for the staff —
 * administrators and moderators, with the same rights: the travellers'
 * requests, the moderation of things, the things, the shops and the
 * categories; rent switched off for the site, a shop or a thing. A shop comes
 * by «Стать продавцом» (the tab «Продавцы: заявки»: approve or reject with a
 * reason), or the staff make one here («Магазины» → the account's @nickname).
 * Every change goes through an admin_* or staff_* function and to the journal.
 */

const t = staffTexts.admin.shop;
const message = (e: unknown) => errorText(e) || ru.auth.errors.generic;
const n = (v: number) => new Intl.NumberFormat("ru-RU").format(v);

const TABS = [
  "requests",
  "applications",
  "moderation",
  "reviews",
  "items",
  "sellers",
  "categories",
] as const;
type Tab = (typeof TABS)[number];
const STATUSES = ["new", "accepted", "done", "rejected", "cancelled"] as const;
type StatusFilter = ShopRequestStatus | "all";
const APPLICATION_STATUSES = ["new", "approved", "rejected", "all"] as const;
type ApplicationFilter = ShopApplicationStatus | "all";
const REPORT_STATUSES = ["new", "resolved", "dismissed", "all"] as const;
type ReportFilter = ShopReportStatus | "all";
type Search = {
  tab?: Exclude<Tab, "requests">;
  status?: StatusFilter;
  /** «Продавцы: заявки»: which ones. */
  applications?: Exclude<ApplicationFilter, "new">;
  /** «Отзывы»: which reports. */
  reports?: Exclude<ReportFilter, "new">;
};

export const Route = createFileRoute("/admin/shop")({
  head: staffHead((s) => `${s.admin.shop.title} — Tourricon`),
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(TABS.includes(s["tab"] as Tab) && s["tab"] !== "requests"
      ? { tab: s["tab"] as Exclude<Tab, "requests"> }
      : {}),
    ...(s["status"] === "all" || STATUSES.includes(s["status"] as ShopRequestStatus)
      ? { status: s["status"] as StatusFilter }
      : {}),
    ...(APPLICATION_STATUSES.includes(s["applications"] as ApplicationFilter) &&
    s["applications"] !== "new"
      ? { applications: s["applications"] as Exclude<ApplicationFilter, "new"> }
      : {}),
    ...(REPORT_STATUSES.includes(s["reports"] as ReportFilter) && s["reports"] !== "new"
      ? { reports: s["reports"] as Exclude<ReportFilter, "new"> }
      : {}),
  }),
  component: ShopAdminPage,
});

function ShopAdminPage() {
  const isAdmin = isAdminProfile(useAuth().profile);
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const tab: Tab = search.tab ?? "requests";
  const shop = useAdminShop();
  const data = shop.data;

  return (
    <div>
      <AdminPageHeader title={t.title}>
        <a
          href="/shop"
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-11 lg:h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
        >
          <ExternalLink className="h-4 w-4" />
          {t.openSite}
        </a>
      </AdminPageHeader>
      <p className="mb-4 max-w-3xl text-[14px] text-muted-foreground">{t.hint}</p>
      {SHOP_ON ? null : (
        <p
          className="mb-4 max-w-3xl rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[14px] text-foreground"
          data-testid="shop-off-note"
        >
          {t.offNote}
        </p>
      )}

      {/* The whole section for visitors (docs/shop.md, «Скрыть раздел»): administrators. */}
      {isAdmin ? <ShopSwitchRow asCard /> : null}
      <SiteRentSwitch />

      <SegmentedTabs<Tab>
        value={tab}
        onChange={(v) =>
          void navigate({ search: v === "requests" ? {} : { tab: v }, replace: true })
        }
        items={[
          { value: "requests", label: t.tabs.requests, count: data?.new_requests },
          {
            value: "applications",
            label: t.tabs.applications,
            count: data?.new_applications,
          },
          { value: "moderation", label: t.tabs.moderation, count: data?.pending_items },
          { value: "reviews", label: t.tabs.reviews, count: data?.new_reports },
          { value: "items", label: t.tabs.items, count: data?.items.length },
          { value: "sellers", label: t.tabs.sellers, count: data?.sellers.length },
          { value: "categories", label: t.tabs.categories },
        ]}
      />

      {tab === "requests" ? (
        <RequestsTab
          status={search.status ?? "new"}
          onStatus={(status) =>
            void navigate({ search: status === "new" ? {} : { status }, replace: true })
          }
        />
      ) : tab === "applications" ? (
        <ApplicationsTab
          status={search.applications ?? "new"}
          onStatus={(status) =>
            void navigate({
              search:
                status === "new"
                  ? { tab: "applications" }
                  : { tab: "applications", applications: status },
              replace: true,
            })
          }
        />
      ) : tab === "moderation" ? (
        <ModerationTab />
      ) : tab === "reviews" ? (
        <ReviewReportsTab
          status={search.reports ?? "new"}
          onStatus={(status) =>
            void navigate({
              search: status === "new" ? { tab: "reviews" } : { tab: "reviews", reports: status },
              replace: true,
            })
          }
        />
      ) : shop.isPending ? (
        <TableSkeleton />
      ) : shop.isError ? (
        <ErrorBlock onRetry={() => void shop.refetch()} />
      ) : tab === "items" ? (
        <ItemsTab data={shop.data} />
      ) : tab === "sellers" ? (
        <SellersTab data={shop.data} />
      ) : (
        <CategoriesTab data={shop.data} />
      )}
    </div>
  );
}

const addButton =
  "inline-flex h-11 lg:h-10 items-center gap-2 rounded-[10px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-60";

/* ---------------- Requests ---------------- */

function RequestsTab({
  status,
  onStatus,
}: {
  status: StatusFilter;
  onStatus: (status: StatusFilter) => void;
}) {
  const r = t.requests;
  const list = useAdminShopRequests(status);
  const [action, setAction] = useState<ShopRequestAction | null>(null);

  return (
    <div>
      <div role="group" aria-label={r.filtersLabel} className="mb-4 flex flex-wrap gap-1.5">
        {(["new", "accepted", "done", "rejected", "cancelled", "all"] as const).map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={status === s}
            onClick={() => onStatus(s)}
            className={cn(
              "h-9 rounded-full border px-3.5 text-[14px] font-semibold transition-colors duration-150",
              status === s
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {r.filters[s]}
          </button>
        ))}
      </div>

      {list.isPending ? (
        <TableSkeleton />
      ) : list.isError ? (
        <ErrorBlock onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <p className="rounded-[12px] border border-dashed border-border bg-card px-5 py-10 text-center text-[14px] text-muted-foreground">
          {status === "all" ? r.empty : r.emptyFiltered}
        </p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.map((x) => (
            <li key={x.id}>
              <ShopRequestRow request={x} onAction={(s) => setAction({ request: x, status: s })} />
            </li>
          ))}
        </ul>
      )}
      <ShopRequestNoteDialog action={action} onClose={() => setAction(null)} />
    </div>
  );
}

/* ---------------- Items ---------------- */

function ItemsTab({ data }: { data: AdminShopOverview }) {
  const i = t.items;
  const [seller, setSeller] = useState<string | undefined>();
  const [editing, setEditing] = useState<AdminShopItem | "new" | null>(null);
  const [deleting, setDeleting] = useState<AdminShopItem | null>(null);
  const save = useSaveShopItem();
  const rent = useSetShopRent();
  const rows = data.items.filter((x) => !seller || x.seller_id === seller);
  const setRent = (x: AdminShopItem, on: boolean) =>
    rent.mutate(
      { scope: "item", id: x.id, on },
      {
        onSuccess: () =>
          toast.success((on ? t.rent.onNow : t.rent.offNow).replace("{name}", x.title_ru)),
        onError: (e) => toast.error(message(e)),
      },
    );

  const toggle = (x: AdminShopItem, v: boolean) =>
    save.mutate(
      { id: x.id, payload: { ...shopItemPayload(x), is_active: v }, previousPhotos: x.photos },
      {
        onSuccess: () =>
          toast.success((v ? t.shownNow : t.hiddenNow).replace("{name}", x.title_ru)),
        onError: (e) => toast.error(message(e)),
      },
    );

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center gap-2">
        {data.sellers.length > 1 ? (
          <SelectField
            label={i.sellerFilter}
            value={seller}
            onChange={setSeller}
            options={data.sellers.map((s) => ({ value: s.id, label: s.name }))}
            allLabel={i.allSellers}
            className="w-56"
          />
        ) : null}
        <button
          type="button"
          disabled={data.sellers.length === 0}
          onClick={() => setEditing("new")}
          className={cn(addButton, "ml-auto")}
        >
          <Plus className="h-4 w-4" />
          {i.add}
        </button>
      </div>
      {data.sellers.length === 0 ? (
        <p className="mb-4 text-[14px] text-muted-foreground">{i.needSeller}</p>
      ) : null}

      <div className={table.wrap}>
        <table className={table.table}>
          <thead>
            <tr>
              <th className={table.th}>{i.columns.photo}</th>
              <th className={table.th}>{i.columns.title}</th>
              <th className={cn(table.th, "hidden md:table-cell")}>{i.columns.seller}</th>
              <th className={table.th}>{i.columns.price}</th>
              <th className={cn(table.th, "hidden lg:table-cell")}>{i.columns.stats}</th>
              <th className={table.th}>{i.columns.shown}</th>
              <th className={table.th}>
                <span className="sr-only">{i.columns.actions}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.length === 0 ? (
              <TableMessage colSpan={7}>{i.empty}</TableMessage>
            ) : (
              rows.map((x) => (
                <tr key={x.id} className={table.row} data-testid="admin-shop-item">
                  <td className={table.td}>
                    <Thumb url={x.photos[0] ?? null} />
                  </td>
                  <td className={table.td}>
                    <a
                      href={`/shop/${x.seller_slug}/${x.slug}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="font-semibold text-foreground hover:text-primary hover:underline"
                    >
                      {x.title_ru}
                    </a>
                    <p className="text-[13px] text-muted-foreground">{x.category_name}</p>
                    <ItemStatusTag item={x} className="mt-1" />
                  </td>
                  <td className={cn(table.td, "hidden md:table-cell")}>{x.seller_name}</td>
                  <td className={cn(table.td, "whitespace-nowrap")}>
                    {x.rent_price_day != null ? (
                      <p>{i.rent.replace("{price}", n(x.rent_price_day))}</p>
                    ) : null}
                    {x.sale_price != null ? (
                      <p>{i.sale.replace("{price}", n(x.sale_price))}</p>
                    ) : null}
                    {x.rent_blocked || x.rent_price_saved != null ? (
                      <p className="text-[13px] text-warning" data-testid="shop-rent-off">
                        {x.rent_price_saved != null
                          ? t.rent.offSaved.replace("{price}", n(x.rent_price_saved))
                          : t.rent.off}
                      </p>
                    ) : null}
                  </td>
                  <td
                    className={cn(
                      table.td,
                      "hidden text-[13px] text-muted-foreground lg:table-cell",
                    )}
                  >
                    {i.stats
                      .replace("{views}", String(x.views_30))
                      .replace("{requests}", String(x.requests_30))
                      .replace("{whatsapp}", String(x.whatsapp_30))}
                  </td>
                  <td className={table.td}>
                    <Switch
                      checked={x.is_active}
                      disabled={save.isPending || (x.status ?? "published") !== "published"}
                      aria-label={t.showLabel.replace("{name}", x.title_ru)}
                      onCheckedChange={(v) => toggle(x, v)}
                    />
                  </td>
                  <td className={cn(table.td, "text-right")}>
                    <span className="inline-flex flex-wrap justify-end gap-1">
                      {x.rent_blocked || x.rent_price_day != null || x.rent_price_saved != null ? (
                        <button
                          type="button"
                          disabled={rent.isPending}
                          onClick={() => setRent(x, !!x.rent_blocked)}
                          className={cn(rowButton, "text-foreground hover:bg-secondary")}
                          data-testid="shop-rent-item"
                        >
                          {x.rent_blocked ? t.rent.turnOn : t.rent.turnOff}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setEditing(x)}
                        className={cn(rowButton, "text-primary hover:bg-secondary")}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        {t.edit}
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleting(x)}
                        className={cn(rowButton, "text-destructive hover:bg-destructive/10")}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        {t.delete}
                      </button>
                    </span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      <ItemDialog
        value={editing}
        sellers={data.sellers}
        categories={data.categories}
        defaultSeller={seller}
        onClose={() => setEditing(null)}
      />
      <DeleteItemDialog item={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

/** «Прокат на сайте»: off — the section is a shop only (docs/shop.md, «Прокат выключен»). */
function SiteRentSwitch() {
  const r = t.rent;
  const flags = useSiteFlags();
  const set = useSetShopRent();
  return (
    <div
      className="mb-5 flex max-w-3xl items-start justify-between gap-4 rounded-[12px] border border-border bg-card px-4 py-3"
      data-testid="shop-rent-site"
    >
      <div className="min-w-0">
        <p className="text-[15px] font-semibold text-foreground">{r.siteTitle}</p>
        <p className="mt-0.5 text-[13px] text-muted-foreground">{r.siteHint}</p>
      </div>
      <Switch
        checked={flags.shop_rent}
        disabled={set.isPending}
        aria-label={r.siteLabel}
        onCheckedChange={(on) =>
          set.mutate(
            { scope: "site", on },
            {
              onSuccess: () => toast.success(on ? r.siteOnNow : r.siteOffNow),
              onError: (e) => toast.error(message(e)),
            },
          )
        }
      />
    </div>
  );
}

function DeleteItemDialog({ item, onClose }: { item: AdminShopItem | null; onClose: () => void }) {
  const i = t.items;
  const remove = useDeleteShopItem();
  const [last, setLast] = useState(item);
  if (item && item !== last) setLast(item);
  const shown = item ?? last;
  const confirm = () => {
    if (!item) return;
    remove.mutate(item.id, {
      onSuccess: () => {
        toast.success(i.deleted);
        onClose();
      },
      onError: (e) => toast.error(message(e)),
    });
  };
  return (
    <AlertDialog open={!!item} onOpenChange={(v) => !v && !remove.isPending && onClose()}>
      <AlertDialogContent className="max-w-[460px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">
            {i.deleteTitle.replace("{name}", shown?.title_ru ?? "")}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">{i.deleteText}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel
            disabled={remove.isPending}
            className="h-10 rounded-[10px] px-4 text-[14px] font-semibold"
          >
            {t.cancel}
          </AlertDialogCancel>
          <button
            type="button"
            onClick={confirm}
            disabled={remove.isPending}
            className="inline-flex h-11 lg:h-10 items-center justify-center gap-2 rounded-[10px] bg-destructive px-4 text-[14px] font-semibold text-destructive-foreground transition-colors duration-150 hover:bg-destructive/90 disabled:opacity-60"
          >
            {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {i.deleteConfirm}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/* ---------------- Shops ---------------- */

function SellersTab({ data }: { data: AdminShopOverview }) {
  const s = t.sellers;
  const [editing, setEditing] = useState<AdminShopSeller | "new" | null>(null);
  const [deleting, setDeleting] = useState<AdminShopSeller | null>(null);
  const save = useSaveShopSeller();
  const rent = useSetShopRent();
  // Wiped out: only the name is left for travellers' requests (docs/shop.md, «Удалить магазин»).
  const sellers = data.sellers.filter((x) => !x.purged_at);
  const toggle = (x: AdminShopSeller, v: boolean) =>
    save.mutate(
      { id: x.id, payload: { ...shopSellerPayload(x), is_active: v }, previousLogo: x.logo_url },
      {
        onSuccess: () => toast.success((v ? t.shownNow : t.hiddenNow).replace("{name}", x.name)),
        onError: (e) => toast.error(message(e)),
      },
    );
  const rentSwitch = (x: AdminShopSeller) => (
    <Switch
      checked={x.rent_allowed !== false}
      disabled={rent.isPending || !!x.deleted_at}
      aria-label={t.rent.sellerLabel.replace("{name}", x.name)}
      data-testid="shop-rent-seller"
      onCheckedChange={(on) =>
        rent.mutate(
          { scope: "seller", id: x.id, on },
          {
            onSuccess: () =>
              toast.success((on ? t.rent.onNow : t.rent.offNow).replace("{name}", x.name)),
            onError: (e) => toast.error(message(e)),
          },
        )
      }
    />
  );
  const shownSwitch = (x: AdminShopSeller) => (
    <Switch
      checked={x.is_active}
      disabled={save.isPending || !!x.deleted_at}
      aria-label={t.showLabel.replace("{name}", x.name)}
      onCheckedChange={(v) => toggle(x, v)}
    />
  );
  const actions = (x: AdminShopSeller) =>
    x.deleted_at ? (
      <a
        href="/admin/trash?kind=shop"
        className={cn(rowButton, "text-primary hover:bg-secondary")}
        data-testid="shop-seller-in-trash"
      >
        <Trash2 className="h-3.5 w-3.5" />
        {s.inTrash}
      </a>
    ) : (
      <>
        <button
          type="button"
          onClick={() => setEditing(x)}
          className={cn(rowButton, "text-primary hover:bg-secondary")}
        >
          <Pencil className="h-3.5 w-3.5" />
          {t.edit}
        </button>
        <button
          type="button"
          onClick={() => setDeleting(x)}
          aria-label={`${s.delete}: ${x.name}`}
          data-testid="shop-seller-delete"
          className={cn(rowButton, "text-destructive hover:bg-destructive/10")}
        >
          <Trash2 className="h-3.5 w-3.5" />
          {s.delete}
        </button>
      </>
    );
  const name = (x: AdminShopSeller) => (
    <span className="flex items-center gap-3">
      <Thumb url={x.logo_url} />
      <span className="min-w-0">
        <a
          href={`/shop/sellers/${x.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="font-semibold text-foreground hover:text-primary hover:underline"
        >
          {x.name}
        </a>
        <span className="block text-[13px] text-muted-foreground">
          {ru.shop.sellers.kind[x.kind]}
        </span>
        {x.deleted_at ? (
          <span className="mt-1 flex flex-wrap items-center gap-1.5">
            <Tag tone="destructive">{s.deletedTag}</Tag>
            {x.deleted_reason ? (
              <span className="text-[12px] text-muted-foreground">{x.deleted_reason}</span>
            ) : null}
          </span>
        ) : null}
      </span>
    </span>
  );
  return (
    <div>
      <div className="mb-4 flex justify-end">
        <button type="button" onClick={() => setEditing("new")} className={addButton}>
          <Plus className="h-4 w-4" />
          {s.add}
        </button>
      </div>

      {/* Phones: a card per shop, its name first — the table had no room for it. */}
      <ul className="flex flex-col gap-3 md:hidden">
        {sellers.length === 0 ? (
          <li className="rounded-[12px] border border-border bg-card px-4 py-8 text-center text-[14px] text-muted-foreground">
            {s.empty}
          </li>
        ) : (
          sellers.map((x) => (
            <li
              key={x.id}
              data-testid="admin-shop-seller-card"
              className="rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)]"
            >
              {name(x)}
              <p className="mt-2 text-[13px] text-muted-foreground">
                {[x.city, s.cardItems.replace("{n}", String(x.items))].filter(Boolean).join(" · ")}
              </p>
              <p className="mt-2">
                <Tag tone={x.telegram_ready ? "success" : "muted"}>
                  {x.telegram_ready ? s.telegramReady : s.telegramOff}
                </Tag>
              </p>
              <div className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-[14px]">
                <label className="flex items-center gap-2">
                  {rentSwitch(x)}
                  {t.rent.column}
                </label>
                <label className="flex items-center gap-2">
                  {shownSwitch(x)}
                  {s.columns.shown}
                </label>
              </div>
              <div className="mt-3 flex flex-wrap justify-end gap-1">{actions(x)}</div>
            </li>
          ))
        )}
      </ul>

      <div className={cn(table.wrap, "hidden md:block")}>
        <table className={table.table}>
          <thead>
            <tr>
              <th className={table.th}>{s.columns.name}</th>
              <th className={cn(table.th, "hidden md:table-cell")}>{s.columns.city}</th>
              <th className={cn(table.th, "hidden lg:table-cell")}>{s.columns.contacts}</th>
              <th className={table.th}>{s.columns.items}</th>
              <th className={cn(table.th, "hidden md:table-cell")}>{s.columns.telegram}</th>
              <th className={table.th}>{t.rent.column}</th>
              <th className={table.th}>{s.columns.shown}</th>
              <th className={table.th}>
                <span className="sr-only">{s.columns.actions}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {sellers.length === 0 ? (
              <TableMessage colSpan={8}>{s.empty}</TableMessage>
            ) : (
              sellers.map((x) => (
                <tr key={x.id} className={table.row} data-testid="admin-shop-seller">
                  <td className={table.td}>{name(x)}</td>
                  <td className={cn(table.td, "hidden md:table-cell")}>{x.city ?? "—"}</td>
                  <td className={cn(table.td, "hidden text-[13px] lg:table-cell")}>
                    <p>{x.whatsapp ? `WhatsApp ${formatWa(x.whatsapp)}` : s.noWhatsapp}</p>
                    {x.phone ? <p className="text-muted-foreground">{x.phone}</p> : null}
                    {x.account ? <p className="text-muted-foreground">{x.account}</p> : null}
                  </td>
                  <td className={cn(table.td, "tabular-nums")}>{x.items}</td>
                  <td className={cn(table.td, "hidden md:table-cell")}>
                    <Tag tone={x.telegram_ready ? "success" : "muted"}>
                      {x.telegram_ready ? s.telegramReady : s.telegramOff}
                    </Tag>
                  </td>
                  <td className={table.td}>{rentSwitch(x)}</td>
                  <td className={table.td}>{shownSwitch(x)}</td>
                  <td className={cn(table.td, "text-right")}>
                    <span className="inline-flex justify-end gap-1">{actions(x)}</span>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
      <SellerDialog value={editing} onClose={() => setEditing(null)} />
      <DeleteShopDialog seller={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

/**
 * «Удалить магазин» (docs/shop.md): a reason the owner sees, then the shop
 * goes to the trash for 14 days; its open requests are closed.
 */
function DeleteShopDialog({
  seller,
  onClose,
}: {
  seller: AdminShopSeller | null;
  onClose: () => void;
}) {
  const s = t.sellers;
  const remove = useDeleteShop();
  const [last, setLast] = useState(seller);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  if (seller && seller !== last) {
    setLast(seller);
    setReason("");
    setError(null);
  }
  const shown = seller ?? last;
  const confirm = () => {
    if (!seller) return;
    const text = reason.trim();
    if (text.length < 3 || text.length > 500) {
      setError(s.deleteReasonRequired);
      return;
    }
    remove.mutate(
      { id: seller.id, reason: text },
      {
        onSuccess: (closed) => {
          toast.success(s.deleted.replace("{name}", seller.name).replace("{n}", String(closed)));
          onClose();
        },
        onError: (e) => setError(message(e)),
      },
    );
  };
  return (
    <AlertDialog open={!!seller} onOpenChange={(v) => !v && !remove.isPending && onClose()}>
      <AlertDialogContent className="max-w-[480px] rounded-[16px]">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-[20px]">
            {s.deleteTitle.replace("{name}", shown?.name ?? "")}
          </AlertDialogTitle>
          <AlertDialogDescription className="text-[15px]">{s.deleteText}</AlertDialogDescription>
        </AlertDialogHeader>
        <label className="flex flex-col gap-1.5">
          <span className="text-[14px] font-semibold text-foreground">{s.deleteReason}</span>
          <textarea
            value={reason}
            onChange={(e) => {
              setReason(e.target.value);
              setError(null);
            }}
            rows={3}
            maxLength={500}
            data-testid="shop-delete-reason"
            className="resize-y rounded-[10px] border border-input bg-card px-3 py-2 text-[15px] text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
          />
          {error ? (
            <span role="alert" className="text-[13px] text-destructive">
              {error}
            </span>
          ) : null}
        </label>
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel
            disabled={remove.isPending}
            className="h-10 rounded-[10px] px-4 text-[14px] font-semibold"
          >
            {t.cancel}
          </AlertDialogCancel>
          <button
            type="button"
            onClick={confirm}
            disabled={remove.isPending}
            className="inline-flex h-11 lg:h-10 items-center justify-center gap-2 rounded-[10px] bg-destructive px-4 text-[14px] font-semibold text-destructive-foreground transition-colors duration-150 hover:bg-destructive/90 disabled:opacity-60"
          >
            {remove.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {s.deleteConfirm}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/* ---------------- Categories ---------------- */

function CategoriesTab({ data }: { data: AdminShopOverview }) {
  const c = t.categories;
  const [editing, setEditing] = useState<AdminShopCategory | "new" | null>(null);
  const save = useSaveShopCategory();
  const toggle = (x: AdminShopCategory, v: boolean) =>
    save.mutate(
      { id: x.id, payload: { ...shopCategoryPayload(x), is_active: v } },
      {
        onSuccess: () => toast.success((v ? t.shownNow : t.hiddenNow).replace("{name}", x.name_ru)),
        onError: (e) => toast.error(message(e)),
      },
    );
  return (
    <div>
      <div className="mb-4 flex justify-end">
        <button type="button" onClick={() => setEditing("new")} className={addButton}>
          <Plus className="h-4 w-4" />
          {c.add}
        </button>
      </div>
      <div className={table.wrap}>
        <table className={table.table}>
          <thead>
            <tr>
              <th className={table.th}>{c.columns.name}</th>
              <th className={cn(table.th, "hidden md:table-cell")}>{c.columns.translations}</th>
              <th className={table.th}>{c.columns.items}</th>
              <th className={table.th}>{c.columns.shown}</th>
              <th className={table.th}>
                <span className="sr-only">{c.columns.actions}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.categories.map((x) => {
              const Icon = shopIcon(x.icon);
              return (
                <tr key={x.id} className={table.row} data-testid="admin-shop-category">
                  <td className={table.td}>
                    <span className="flex items-center gap-2.5 font-semibold text-foreground">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-secondary text-primary">
                        <Icon className="h-4 w-4" aria-hidden />
                      </span>
                      {x.name_ru}
                    </span>
                  </td>
                  <td
                    className={cn(
                      table.td,
                      "hidden text-[13px] text-muted-foreground md:table-cell",
                    )}
                  >
                    {[x.name_en, x.name_ky].filter(Boolean).join(" / ") || "—"}
                  </td>
                  <td className={cn(table.td, "tabular-nums")}>{x.items}</td>
                  <td className={table.td}>
                    <Switch
                      checked={x.is_active}
                      disabled={save.isPending}
                      aria-label={t.showLabel.replace("{name}", x.name_ru)}
                      onCheckedChange={(v) => toggle(x, v)}
                    />
                  </td>
                  <td className={cn(table.td, "text-right")}>
                    <button
                      type="button"
                      onClick={() => setEditing(x)}
                      className={cn(rowButton, "text-primary hover:bg-secondary")}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      {t.edit}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <CategoryDialog value={editing} onClose={() => setEditing(null)} />
    </div>
  );
}
