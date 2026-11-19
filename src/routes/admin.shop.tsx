import { createFileRoute } from "@tanstack/react-router";
import { ExternalLink, Loader2, Pencil, Phone, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import {
  AdminPageHeader,
  dialogButton,
  dialogField,
  rowButton,
  SelectField,
  table,
  TableMessage,
  Tabs,
  Tag,
  Thumb,
} from "@/components/admin/AdminUi";
import { CategoryDialog, ItemDialog, SellerDialog } from "@/components/admin/shop/ShopDialogs";
import { WhatsAppLogo } from "@/components/auth/WhatsAppSignIn";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ShopStatusBadge } from "@/components/shop/ShopRequests";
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
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import ru from "@/i18n/ru";
import { formatDateTime } from "@/lib/admin";
import { formatWa, waDigits, waLink } from "@/lib/contactLinks";
import { errorText } from "@/lib/errors";
import { noindex } from "@/lib/seo";
import {
  SHOP_ON,
  shopCategoryPayload,
  shopDay,
  shopItemPayload,
  shopSellerPayload,
  useAdminShop,
  useAdminShopRequests,
  useDeleteShopItem,
  useSaveShopCategory,
  useSaveShopItem,
  useSaveShopSeller,
  useSetShopRequestStatus,
  type AdminShopCategory,
  type AdminShopItem,
  type AdminShopOverview,
  type AdminShopRequest,
  type AdminShopSeller,
  type ShopRequestStatus,
} from "@/lib/shop";
import { cn } from "@/lib/utils";

/*
 * /admin/shop (docs/shop.md): «Всё для туристов» for the admin — the
 * travellers' requests, the things, the shops and the categories. Every
 * change goes through an admin_* function and to the journal.
 */

const t = ru.admin.shop;
const message = (e: unknown) => errorText(e) || ru.auth.errors.generic;
const n = (v: number) => new Intl.NumberFormat("ru-RU").format(v);

const TABS = ["requests", "items", "sellers", "categories"] as const;
type Tab = (typeof TABS)[number];
const STATUSES = ["new", "accepted", "done", "rejected", "cancelled"] as const;
type StatusFilter = ShopRequestStatus | "all";
type Search = { tab?: Exclude<Tab, "requests">; status?: StatusFilter };

export const Route = createFileRoute("/admin/shop")({
  head: () => ({ meta: [{ title: `${t.title} — Tourricon` }, noindex()] }),
  validateSearch: (s: Record<string, unknown>): Search => ({
    ...(s["tab"] === "items" || s["tab"] === "sellers" || s["tab"] === "categories"
      ? { tab: s["tab"] }
      : {}),
    ...(s["status"] === "all" || STATUSES.includes(s["status"] as ShopRequestStatus)
      ? { status: s["status"] as StatusFilter }
      : {}),
  }),
  component: ShopAdminPage,
});

function ShopAdminPage() {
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
          className="inline-flex h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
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

      <Tabs<Tab>
        value={tab}
        onChange={(v) =>
          void navigate({ search: v === "requests" ? {} : { tab: v }, replace: true })
        }
        items={[
          { value: "requests", label: t.tabs.requests, count: data?.new_requests },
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
  "inline-flex h-10 items-center gap-2 rounded-[10px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-60";

/* ---------------- Requests ---------------- */

type Action = { request: AdminShopRequest; status: "accepted" | "rejected" | "done" };

function RequestsTab({
  status,
  onStatus,
}: {
  status: StatusFilter;
  onStatus: (status: StatusFilter) => void;
}) {
  const r = t.requests;
  const list = useAdminShopRequests(status);
  const [action, setAction] = useState<Action | null>(null);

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
              <RequestRow request={x} onAction={(s) => setAction({ request: x, status: s })} />
            </li>
          ))}
        </ul>
      )}
      <NoteDialog action={action} onClose={() => setAction(null)} />
    </div>
  );
}

function RequestRow({
  request: x,
  onAction,
}: {
  request: AdminShopRequest;
  onAction: (status: Action["status"]) => void;
}) {
  const r = t.requests;
  const wa = waDigits(x.phone);
  const facts = [
    x.mode === "rent" && x.date_from && x.date_to
      ? r.rent
          .replace("{from}", shopDay("ru", x.date_from))
          .replace("{to}", shopDay("ru", x.date_to))
      : r.buy,
    r.pieces.replace("{n}", String(x.quantity)),
    x.size ? r.size.replace("{size}", x.size) : null,
  ].filter(Boolean);
  return (
    <article
      data-testid="admin-shop-request"
      className="rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)]"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[16px] font-semibold text-foreground">
            {x.item.slug ? (
              <a
                href={`/shop/${x.seller.slug}/${x.item.slug}`}
                target="_blank"
                rel="noopener noreferrer"
                className="hover:text-primary hover:underline"
              >
                {x.item.title}
              </a>
            ) : (
              <>
                {x.item.title} <Tag>{r.removed}</Tag>
              </>
            )}
          </h2>
          <p className="mt-0.5 text-[14px] text-muted-foreground">
            {x.seller.name}
            {x.seller_phone ? ` · ${x.seller_phone}` : ""}
          </p>
        </div>
        <ShopStatusBadge status={x.status} />
      </div>

      <div className="mt-3 grid gap-3 text-[14px] sm:grid-cols-2">
        <div>
          <p className="font-semibold text-foreground">{x.name}</p>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
            <a
              href={`tel:${x.phone.replace(/[^\d+]/g, "")}`}
              className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
            >
              <Phone className="h-3.5 w-3.5" />
              {x.phone}
            </a>
            {wa ? (
              <a
                href={waLink(wa)}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={r.whatsapp}
                title={r.whatsapp}
                className="inline-flex items-center gap-1.5 font-medium text-primary hover:underline"
              >
                <WhatsAppLogo className="h-4 w-4" />
                WhatsApp
              </a>
            ) : null}
          </p>
          {x.tour ? (
            <p className="mt-1 text-muted-foreground">
              {r.fromTour.replace("{title}", x.tour.title)}
            </p>
          ) : null}
        </div>
        <div>
          <p className="text-foreground">{facts.join(" · ")}</p>
          <p className="mt-1 font-semibold text-foreground">
            {r.total.replace("{total}", n(x.total))}
            {x.deposit ? (
              <span className="ml-2 font-normal text-muted-foreground">
                + {r.deposit.replace("{price}", n(x.deposit))}
              </span>
            ) : null}
          </p>
          <p className="mt-1 text-[13px] text-muted-foreground">
            {r.sentAt.replace("{date}", formatDateTime(x.created_at))}
          </p>
        </div>
      </div>
      {x.comment ? (
        <p className="mt-3 whitespace-pre-line rounded-[10px] bg-muted/60 px-3 py-2 text-[14px] text-foreground">
          {x.comment}
        </p>
      ) : null}
      {x.seller_note ? (
        <p className="mt-2 text-[13px] text-muted-foreground">
          {ru.shop.my.note.replace("{note}", x.seller_note)}
        </p>
      ) : null}

      {x.status === "new" || x.status === "accepted" ? (
        <div className="mt-3 flex flex-wrap gap-2 border-t border-border pt-3">
          {x.status === "new" ? (
            <button
              type="button"
              onClick={() => onAction("accepted")}
              className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
            >
              {r.accept}
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onAction("done")}
              className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
            >
              {r.done}
            </button>
          )}
          <button
            type="button"
            onClick={() => onAction("rejected")}
            className={cn(
              dialogButton,
              "border border-border bg-card text-destructive hover:bg-destructive/10",
            )}
          >
            {r.reject}
          </button>
        </div>
      ) : null}
    </article>
  );
}

/** Confirms a change of status with a message for the traveller. */
function NoteDialog({ action, onClose }: { action: Action | null; onClose: () => void }) {
  const r = t.requests;
  const change = useSetShopRequestStatus();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [last, setLast] = useState(action);
  if (action && action !== last) {
    setLast(action);
    setNote("");
    setError(null);
  }
  const shown = action ?? last;

  const confirm = () => {
    if (!action) return;
    setError(null);
    change.mutate(
      {
        id: action.request.id,
        status: action.status,
        ...(note.trim() ? { note: note.trim() } : {}),
      },
      {
        onSuccess: () => {
          toast.success(r.changed[action.status]);
          onClose();
        },
        onError: (e) => setError(message(e)),
      },
    );
  };

  return (
    <Dialog open={!!action} onOpenChange={(v) => !v && !change.isPending && onClose()}>
      <DialogContent className="max-w-[480px] rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="text-[20px]">
            {shown ? r.noteTitle[shown.status] : ""}
          </DialogTitle>
          <DialogDescription className="text-[14px]">
            {shown ? `${shown.request.item.title} · ${shown.request.name}` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-1.5">
          <label htmlFor="shop-note" className="text-[14px] font-semibold text-foreground">
            {r.noteLabel}
          </label>
          <textarea
            id="shop-note"
            rows={3}
            maxLength={500}
            value={note}
            placeholder={shown ? r.notePlaceholder[shown.status] : ""}
            onChange={(e) => setNote(e.target.value)}
            className={cn(dialogField, "resize-y")}
          />
          <p className="text-[13px] text-muted-foreground">{r.noteHint}</p>
          {error ? (
            <p role="alert" className="text-[13px] text-destructive">
              {error}
            </p>
          ) : null}
        </div>
        <DialogFooter className="gap-2 sm:gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={change.isPending}
            className={cn(
              dialogButton,
              "border border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {t.cancel}
          </button>
          <button
            type="button"
            onClick={confirm}
            disabled={change.isPending}
            className={cn(
              dialogButton,
              shown?.status === "rejected"
                ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                : "bg-primary text-primary-foreground hover:bg-primary/90",
            )}
          >
            {change.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {shown
              ? r[
                  shown.status === "accepted"
                    ? "accept"
                    : shown.status === "done"
                      ? "done"
                      : "reject"
                ]
              : ""}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- Items ---------------- */

function ItemsTab({ data }: { data: AdminShopOverview }) {
  const i = t.items;
  const [seller, setSeller] = useState<string | undefined>();
  const [editing, setEditing] = useState<AdminShopItem | "new" | null>(null);
  const [deleting, setDeleting] = useState<AdminShopItem | null>(null);
  const save = useSaveShopItem();
  const rows = data.items.filter((x) => !seller || x.seller_id === seller);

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
                  </td>
                  <td className={cn(table.td, "hidden md:table-cell")}>{x.seller_name}</td>
                  <td className={cn(table.td, "whitespace-nowrap")}>
                    {x.rent_price_day != null ? (
                      <p>{i.rent.replace("{price}", n(x.rent_price_day))}</p>
                    ) : null}
                    {x.sale_price != null ? (
                      <p>{i.sale.replace("{price}", n(x.sale_price))}</p>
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
                      disabled={save.isPending}
                      aria-label={t.showLabel.replace("{name}", x.title_ru)}
                      onCheckedChange={(v) => toggle(x, v)}
                    />
                  </td>
                  <td className={cn(table.td, "text-right")}>
                    <span className="inline-flex gap-1">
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
            className="inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-destructive px-4 text-[14px] font-semibold text-destructive-foreground transition-colors duration-150 hover:bg-destructive/90 disabled:opacity-60"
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
  const save = useSaveShopSeller();
  const toggle = (x: AdminShopSeller, v: boolean) =>
    save.mutate(
      { id: x.id, payload: { ...shopSellerPayload(x), is_active: v }, previousLogo: x.logo_url },
      {
        onSuccess: () => toast.success((v ? t.shownNow : t.hiddenNow).replace("{name}", x.name)),
        onError: (e) => toast.error(message(e)),
      },
    );
  return (
    <div>
      <div className="mb-4 flex justify-end">
        <button type="button" onClick={() => setEditing("new")} className={addButton}>
          <Plus className="h-4 w-4" />
          {s.add}
        </button>
      </div>
      <div className={table.wrap}>
        <table className={table.table}>
          <thead>
            <tr>
              <th className={table.th}>{s.columns.name}</th>
              <th className={cn(table.th, "hidden md:table-cell")}>{s.columns.city}</th>
              <th className={cn(table.th, "hidden lg:table-cell")}>{s.columns.contacts}</th>
              <th className={table.th}>{s.columns.items}</th>
              <th className={cn(table.th, "hidden md:table-cell")}>{s.columns.telegram}</th>
              <th className={table.th}>{s.columns.shown}</th>
              <th className={table.th}>
                <span className="sr-only">{s.columns.actions}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {data.sellers.length === 0 ? (
              <TableMessage colSpan={7}>{s.empty}</TableMessage>
            ) : (
              data.sellers.map((x) => (
                <tr key={x.id} className={table.row} data-testid="admin-shop-seller">
                  <td className={table.td}>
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
                      </span>
                    </span>
                  </td>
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
                  <td className={table.td}>
                    <Switch
                      checked={x.is_active}
                      disabled={save.isPending}
                      aria-label={t.showLabel.replace("{name}", x.name)}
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
              ))
            )}
          </tbody>
        </table>
      </div>
      <SellerDialog value={editing} onClose={() => setEditing(null)} />
    </div>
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
