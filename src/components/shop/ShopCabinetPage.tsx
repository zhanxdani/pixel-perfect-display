import { Link } from "@tanstack/react-router";
import {
  ExternalLink,
  EyeOff,
  ImagePlus,
  Loader2,
  MessageSquareReply,
  Pencil,
  Plus,
  Send,
  Trash2,
} from "lucide-react";
import { useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { dialogButton, dialogField, rowButton, table, Thumb } from "@/components/admin/AdminUi";
import { SegmentedTabs } from "@/components/SegmentedTabs";
import { ItemDialog } from "@/components/admin/shop/ShopDialogs";
import { ItemStatusTag } from "@/components/admin/shop/ShopModeration";
import {
  ShopRequestNoteDialog,
  ShopRequestRow,
  type ShopRequestAction,
} from "@/components/admin/shop/ShopRequestCards";
import { FormAlert } from "@/components/auth/AuthForm";
import { TelegramLogo } from "@/components/auth/TelegramButton";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import type { ShopCabinetStatus, ShopCabinetTab } from "@/components/shop/cabinetSearch";
import {
  ShopRating,
  ShopReportButton,
  ShopReportDialog,
  ShopReviewCard,
} from "@/components/shop/ShopReviews";
import { TelegramConnectDialog } from "@/components/telegram/TelegramConnectDialog";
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
import { OwnerTrash } from "@/components/trash/TrashList";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import { removeShopMedia, SHOP_REPLY_MAX, ShopFileError, uploadShopPhoto } from "@/lib/shop";
import { useSiteFlags } from "@/lib/siteFlags";
import {
  sellerProfilePayload,
  useMyShopDeleted,
  useMyShopState,
  useSellerDeleteItem,
  useSellerReplyReview,
  useSellerRequests,
  useSellerReviews,
  useSellerSaveProfile,
  useSellerSetItemActive,
  useSellerShop,
  useSellerSubmitItem,
  type SellerItem,
  type SellerProfilePayload,
  type SellerShop,
} from "@/lib/shopCabinet";
import { useMyTrash } from "@/lib/trash";
import { cn } from "@/lib/utils";

/*
 * /shop-cabinet — «Мой магазин» (docs/shop.md, «Режим магазина»): the cabinet
 * of a shop whose application the staff approved. Its things (a new one and
 * the changes of a title, texts and photos wait for a moderator; prices and
 * the stock change at once), the travellers' requests, the profile and the
 * numbers of the last 30 days. Russian only, like the other cabinets. A shop
 * the staff switched off still opens it, for reading.
 */

const t = staffTexts.shopCabinet;
const message = (e: unknown) => errorText(e) || ru.auth.errors.generic;
const n = (v: number) => new Intl.NumberFormat("ru-RU").format(v);

const primary =
  "inline-flex h-10 items-center justify-center gap-2 rounded-[10px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-60";
const panel = "rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] md:p-6";
const dashed =
  "rounded-[12px] border border-dashed border-border bg-card px-5 py-10 text-center text-[15px] text-muted-foreground";

export function ShopCabinetPage({
  tab,
  status,
  onTab,
  onStatus,
}: {
  tab: ShopCabinetTab;
  status: ShopCabinetStatus;
  onTab: (tab: ShopCabinetTab) => void;
  onStatus: (status: ShopCabinetStatus) => void;
}) {
  const state = useMyShopState();
  const hasShop = !!state.data?.seller;
  const shop = useSellerShop(hasShop);
  // Deleted by the team (docs/shop.md, «Удалить магазин»): its own notice.
  const deleted = useMyShopDeleted(hasShop);
  const [telegram, setTelegram] = useState<"closed" | "ask" | "saved">("closed");

  if (state.isPending || (hasShop && shop.isPending)) {
    return (
      <div className="container-page section-y">
        <LoadingBlock />
      </div>
    );
  }
  if (!hasShop) return <NoShop />;
  if (shop.isError || !shop.data) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void shop.refetch()} />
      </div>
    );
  }
  const data = shop.data;
  const s = data.seller;
  const removed = deleted.data;

  return (
    <div className="container-page section-y">
      <header className="flex flex-wrap items-center gap-4">
        <Thumb url={s.logo_url} />
        <div className="min-w-0 flex-1">
          <p className="text-[14px] font-semibold text-primary">{t.title}</p>
          <h1 className="h2-display text-foreground">{s.name}</h1>
        </div>
        <a
          href={`/shop/sellers/${s.slug}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary sm:w-auto"
        >
          <ExternalLink className="h-4 w-4" />
          {t.openPage}
        </a>
      </header>

      {/* Deleted by the team: why, and when it is wiped out; the chat with the team is the way to dispute it. */}
      {removed ? (
        <div
          data-testid="shop-cabinet-deleted"
          role="status"
          className="mt-4 rounded-[12px] border border-destructive/30 bg-destructive/5 px-4 py-3 text-[15px] text-foreground"
        >
          <p className="flex items-start gap-2">
            <Trash2 className="mt-0.5 h-4 w-4 shrink-0 text-destructive" aria-hidden />
            {t.deleted.replace(
              "{date}",
              removed.purge_after
                ? new Intl.DateTimeFormat("ru-RU", {
                    day: "numeric",
                    month: "long",
                    timeZone: "Asia/Bishkek",
                  }).format(new Date(removed.purge_after))
                : "Через 14 дней",
            )}
          </p>
          {removed.reason ? (
            <p className="mt-1 pl-6 text-[14px] text-muted-foreground">
              {t.deletedReason.replace("{reason}", removed.reason)}
            </p>
          ) : null}
          <Link
            to="/account/messages"
            search={{ with: "team" }}
            className="mt-2 ml-6 inline-flex text-[14px] font-semibold text-primary hover:underline"
          >
            {t.deletedWrite}
          </Link>
        </div>
      ) : s.is_active ? null : (
        <p
          data-testid="shop-cabinet-inactive"
          className="mt-4 flex items-start gap-2 rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[15px] text-foreground"
        >
          <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-warning" />
          {t.inactive}
        </p>
      )}
      {data.telegram_ready ? null : (
        <button
          type="button"
          onClick={() => setTelegram("ask")}
          data-testid="shop-cabinet-telegram"
          className="mt-4 flex w-full items-center gap-3 rounded-[14px] border border-[#27A7E7]/30 bg-[#27A7E7]/[0.06] px-4 py-3 text-left transition-colors duration-150 hover:bg-[#27A7E7]/10"
        >
          <TelegramLogo className="h-8 w-8 shrink-0" />
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-semibold text-foreground">
              {t.telegram.title}
            </span>
            <span className="block text-[13px] leading-snug text-muted-foreground">
              {t.telegram.text}
            </span>
          </span>
          <span className="shrink-0 text-[14px] font-semibold text-primary">
            {t.telegram.connect}
          </span>
        </button>
      )}

      <div className="mt-6">
        <SegmentedTabs<ShopCabinetTab>
          value={tab}
          onChange={onTab}
          items={[
            { value: "items", label: t.tabs.items, count: data.items.length },
            { value: "requests", label: t.tabs.requests, count: data.new_requests },
            { value: "reviews", label: t.tabs.reviews },
            { value: "profile", label: t.tabs.profile },
            { value: "stats", label: t.tabs.stats },
          ]}
        />
      </div>

      {tab === "items" ? (
        <ItemsTab data={data} onNeedTelegram={() => setTelegram("saved")} />
      ) : tab === "requests" ? (
        <RequestsTab status={status} onStatus={onStatus} />
      ) : tab === "reviews" ? (
        <ReviewsTab active={s.is_active} />
      ) : tab === "profile" ? (
        <ProfileTab key={s.id} seller={s} />
      ) : (
        <StatsTab items={data.items} />
      )}

      <TelegramConnectDialog
        open={telegram !== "closed"}
        onOpenChange={(v) => {
          if (!v) {
            setTelegram("closed");
            void shop.refetch();
          }
        }}
        returnTo="/shop-cabinet"
        reason={telegram === "saved" ? t.telegram.savedReason : t.telegram.text}
      />
    </div>
  );
}

/** No shop on this account: the way to it is «Стать продавцом» (or the staff make one). */
function NoShop() {
  return (
    <section className="container-page section-y" data-testid="shop-cabinet-none">
      <h1 className="h2-display text-foreground">{t.noShop.title}</h1>
      <p className="mt-3 max-w-xl text-[17px] text-muted-foreground">{t.noShop.text}</p>
      <Link to="/shop/sell" className={cn(primary, "mt-6 h-12 rounded-full px-6 text-[16px]")}>
        {t.noShop.cta}
      </Link>
    </section>
  );
}

/* ---------------- Things ---------------- */

function ItemsTab({ data, onNeedTelegram }: { data: SellerShop; onNeedTelegram: () => void }) {
  const i = t.items;
  const rentOn = useSiteFlags().shop_rent;
  // «Удалённые» (docs/trash.md): 14 days before a deleted thing is wiped out.
  const deleted = (useMyTrash().data ?? []).filter((e) => e.kind === "shop_item");
  const active = data.seller.is_active;
  const [editing, setEditing] = useState<SellerItem | "new" | null>(null);
  const [deleting, setDeleting] = useState<SellerItem | null>(null);
  const submit = useSellerSubmitItem();
  const show = useSellerSetItemActive();
  // A category the staff hid stays in the list of a thing that already has it.
  const categories = (current?: string) =>
    data.categories
      .filter((c) => c.is_active || c.id === current)
      .map((c) => ({ id: c.id, name_ru: c.name }));

  const send = (x: SellerItem) => {
    if (!data.telegram_ready) return onNeedTelegram();
    submit.mutate(x.id, {
      onSuccess: () => toast.success(i.sent.replace("{name}", x.title_ru)),
      onError: (e) => toast.error(message(e)),
    });
  };
  const toggle = (x: SellerItem, v: boolean) =>
    show.mutate(
      { id: x.id, active: v },
      {
        onSuccess: () =>
          toast.success((v ? i.shownNow : i.hiddenNow).replace("{name}", x.title_ru)),
        onError: (e) => toast.error(message(e)),
      },
    );

  return (
    <div>
      <div className="mb-4 flex justify-end">
        <button
          type="button"
          disabled={!active}
          onClick={() => setEditing("new")}
          data-testid="shop-cabinet-add"
          className={primary}
        >
          <Plus className="h-4 w-4" />
          {i.add}
        </button>
      </div>

      {!rentOn || data.items.some((x) => x.rent_blocked || x.rent_price_saved != null) ? (
        <p
          data-testid="shop-cabinet-rent-off"
          className="mb-4 rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[14px] text-foreground"
        >
          {rentOn ? i.rentOffSome : i.rentOffSite}
        </p>
      ) : null}

      {data.items.length === 0 ? (
        <p className={dashed}>{i.empty}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {data.items.map((x) => {
            const status = x.status;
            const title = x.pending_edit?.title_ru ?? x.title_ru;
            return (
              <li
                key={x.id}
                data-testid="shop-cabinet-item"
                className="flex flex-col gap-3 rounded-[12px] border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:flex-row sm:items-start"
              >
                <Thumb url={(x.pending_edit?.photos ?? x.photos)[0] ?? null} />
                <div className="min-w-0 flex-1">
                  <h2 className="text-[16px] font-semibold text-foreground">{title}</h2>
                  <p className="mt-0.5 text-[14px] text-muted-foreground">
                    {[
                      x.category_name,
                      x.rent_price_day != null
                        ? i.rent.replace("{price}", n(x.rent_price_day))
                        : null,
                      x.sale_price != null ? i.sale.replace("{price}", n(x.sale_price)) : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                  <ItemStatusTag item={x} className="mt-2" />
                  <p className="mt-2 text-[14px] text-foreground" data-testid="shop-cabinet-note">
                    {status === "rejected"
                      ? i.rejected.replace("{reason}", x.reject_reason ?? "—")
                      : x.edit_status === "rejected"
                        ? i.editRejected.replace("{reason}", x.reject_reason ?? "—")
                        : x.edit_status === "pending"
                          ? i.editPending
                          : status === "pending"
                            ? i.pending
                            : status === "draft"
                              ? i.draft
                              : null}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 sm:justify-end">
                  {status === "published" ? (
                    <label className="mr-1 inline-flex items-center gap-2 text-[13px] text-muted-foreground">
                      {i.shown}
                      <Switch
                        checked={x.is_active}
                        disabled={show.isPending || !active}
                        aria-label={i.show.replace("{name}", x.title_ru)}
                        onCheckedChange={(v) => toggle(x, v)}
                      />
                    </label>
                  ) : null}
                  {status === "draft" || status === "rejected" ? (
                    <button
                      type="button"
                      disabled={submit.isPending || !active}
                      onClick={() => send(x)}
                      className={cn(rowButton, "text-primary hover:bg-secondary")}
                    >
                      <Send className="h-3.5 w-3.5" />
                      {i.send}
                    </button>
                  ) : null}
                  <a
                    href={`/shop/${data.seller.slug}/${x.slug}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={cn(rowButton, "text-foreground hover:bg-secondary")}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    {i.view}
                  </a>
                  <button
                    type="button"
                    disabled={!active}
                    onClick={() => setEditing(x)}
                    className={cn(rowButton, "text-primary hover:bg-secondary")}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {i.edit}
                  </button>
                  <button
                    type="button"
                    disabled={!active}
                    onClick={() => setDeleting(x)}
                    className={cn(rowButton, "text-destructive hover:bg-destructive/10")}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {i.delete}
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      )}

      <OwnerTrash entries={deleted} hint={staffTexts.trash.ownerItemsHint} />

      <ItemDialog
        value={editing}
        categories={categories(editing && editing !== "new" ? editing.category_id : undefined)}
        cabinet={{ kind: data.seller.kind, telegramReady: data.telegram_ready, onNeedTelegram }}
        onClose={() => setEditing(null)}
      />
      <DeleteDialog item={deleting} onClose={() => setDeleting(null)} />
    </div>
  );
}

function DeleteDialog({ item, onClose }: { item: SellerItem | null; onClose: () => void }) {
  const i = t.items;
  const remove = useSellerDeleteItem();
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
            {staffTexts.admin.shop.cancel}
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

/* ---------------- Requests ---------------- */

function RequestsTab({
  status,
  onStatus,
}: {
  status: ShopCabinetStatus;
  onStatus: (status: ShopCabinetStatus) => void;
}) {
  const r = staffTexts.admin.shop.requests;
  const list = useSellerRequests(status);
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
        <LoadingBlock />
      ) : list.isError ? (
        <ErrorBlock onRetry={() => void list.refetch()} />
      ) : list.data.length === 0 ? (
        <p className={dashed}>{status === "all" ? t.requests.empty : t.requests.emptyFiltered}</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {list.data.map((x) => (
            <li key={x.id}>
              <ShopRequestRow
                own
                request={x}
                onAction={(s) => setAction({ request: x, status: s })}
              />
            </li>
          ))}
        </ul>
      )}
      <ShopRequestNoteDialog own action={action} onClose={() => setAction(null)} />
    </div>
  );
}

/* ---------------- Reviews ---------------- */

/** The shop's reviews: its rating, an answer to each (once), a report to the staff. */
function ReviewsTab({ active }: { active: boolean }) {
  const r = t.reviews;
  const list = useSellerReviews();
  const [replying, setReplying] = useState<string | null>(null);
  const [reporting, setReporting] = useState<string | null>(null);
  if (list.isPending) return <LoadingBlock />;
  if (list.isError) return <ErrorBlock onRetry={() => void list.refetch()} />;
  const data = list.data;
  return (
    <div>
      <p className="mb-4 flex flex-wrap items-center gap-x-3 text-[16px] text-muted-foreground">
        <ShopRating rating={data.rating_avg} reviews={data.rating_count} words />
      </p>
      {data.reviews.length === 0 ? (
        <p className={dashed}>{r.empty}</p>
      ) : (
        <ul className="flex flex-col gap-4">
          {data.reviews.map((x) => (
            <li key={x.id}>
              <ShopReviewCard
                review={x}
                action={
                  <ShopReportButton reported={x.reported} onClick={() => setReporting(x.id)} />
                }
              >
                {x.reply ? null : replying === x.id ? (
                  <ReplyForm id={x.id} onDone={() => setReplying(null)} />
                ) : (
                  <button
                    type="button"
                    disabled={!active}
                    onClick={() => setReplying(x.id)}
                    className={cn(rowButton, "mt-3 text-primary hover:bg-secondary")}
                  >
                    <MessageSquareReply className="h-3.5 w-3.5" />
                    {r.replyAction}
                  </button>
                )}
              </ShopReviewCard>
            </li>
          ))}
        </ul>
      )}
      <ShopReportDialog reviewId={reporting} onClose={() => setReporting(null)} />
    </div>
  );
}

function ReplyForm({ id, onDone }: { id: string; onDone: () => void }) {
  const r = t.reviews;
  const reply = useSellerReplyReview();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!text.trim()) return setError(r.replyRequired);
    reply.mutate(
      { id, reply: text.trim() },
      {
        onSuccess: () => {
          toast.success(r.replied);
          onDone();
        },
        onError: (err) => setError(message(err)),
      },
    );
  };
  return (
    <form onSubmit={onSubmit} noValidate className="mt-3 flex flex-col gap-2">
      <label htmlFor={`reply-${id}`} className="sr-only">
        {r.replyAction}
      </label>
      <textarea
        id={`reply-${id}`}
        rows={3}
        maxLength={SHOP_REPLY_MAX}
        autoFocus
        value={text}
        placeholder={r.replyPlaceholder}
        onChange={(e) => setText(e.target.value)}
        className={cn(dialogField, "resize-y")}
      />
      <span className="flex justify-between gap-3 text-[13px] text-muted-foreground">
        <span>{r.replyHint.replace("{max}", String(SHOP_REPLY_MAX))}</span>
        <span>
          {text.trim().length} / {SHOP_REPLY_MAX}
        </span>
      </span>
      {error ? (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      ) : null}
      <span className="flex flex-wrap gap-2">
        <button type="submit" disabled={reply.isPending} className={primary}>
          {reply.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {r.replySubmit}
        </button>
        <button
          type="button"
          onClick={onDone}
          disabled={reply.isPending}
          className={cn(
            dialogButton,
            "border border-border bg-card text-foreground hover:bg-secondary",
          )}
        >
          {staffTexts.admin.shop.cancel}
        </button>
      </span>
    </form>
  );
}

/* ---------------- The profile ---------------- */

function Field({
  id,
  label,
  hint,
  error,
  children,
}: {
  id: string;
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  children: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <label htmlFor={id} className="text-[14px] font-semibold text-foreground">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[13px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

function ProfileTab({ seller }: { seller: SellerShop["seller"] }) {
  const p = t.profile;
  const save = useSellerSaveProfile();
  const [form, setForm] = useState<SellerProfilePayload>(() => sellerProfilePayload(seller));
  const [errors, setErrors] = useState<
    Partial<Record<"city" | "address" | "whatsapp" | "logo", string>>
  >({});
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  /** Logos uploaded in this form and not saved: removed when replaced. */
  const uploaded = useRef<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const set = <K extends keyof SellerProfilePayload>(key: K, v: SellerProfilePayload[K]) => {
    setForm((s) => ({ ...s, [key]: v }));
    setErrors(({ [key as "city"]: _gone, ...rest }) => rest);
  };
  const off = !seller.is_active;
  const busy = save.isPending || uploading || off;
  const input10 = cn(dialogField, "h-10");

  const pick = async (file: File) => {
    setErrors(({ logo: _logo, ...rest }) => rest);
    setUploading(true);
    try {
      const url = await uploadShopPhoto(file);
      void removeShopMedia(uploaded.current);
      uploaded.current = [url];
      setForm((s) => ({ ...s, logo_url: url }));
    } catch (e) {
      setErrors((s) => ({
        ...s,
        logo: e instanceof ShopFileError ? e.message : staffTexts.admin.home.uploadFailed,
      }));
    } finally {
      setUploading(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const next: typeof errors = {};
    if (!form.city.trim()) next.city = p.required;
    if (!form.address.trim()) next.address = p.required;
    if (form.whatsapp.replace(/\D/g, "").length < 9) next.whatsapp = p.invalidWhatsapp;
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    save.mutate(form, {
      onSuccess: () => {
        uploaded.current = [];
        toast.success(p.saved);
      },
      onError: (err) => setFormError(message(err)),
    });
  };

  return (
    <form onSubmit={onSubmit} noValidate className={cn(panel, "flex max-w-3xl flex-col gap-4")}>
      <h2 className="text-[20px] font-bold text-foreground">{p.title}</h2>
      {formError ? <FormAlert>{formError}</FormAlert> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="sp-name" label={p.name} hint={p.nameHint}>
          <input id="sp-name" value={seller.name} disabled className={cn(input10, "opacity-70")} />
        </Field>
        <Field id="sp-page" label={p.page}>
          <input
            id="sp-page"
            value={`/shop/sellers/${seller.slug}`}
            disabled
            className={cn(input10, "opacity-70")}
          />
        </Field>
        <Field id="sp-city" label={`${p.city} *`} error={errors.city}>
          <input
            id="sp-city"
            value={form.city}
            maxLength={80}
            onChange={(e) => set("city", e.target.value)}
            aria-invalid={!!errors.city}
            className={input10}
          />
        </Field>
        <Field id="sp-address" label={`${p.address} *`} error={errors.address}>
          <input
            id="sp-address"
            value={form.address}
            maxLength={200}
            onChange={(e) => set("address", e.target.value)}
            aria-invalid={!!errors.address}
            className={input10}
          />
        </Field>
        <Field id="sp-hours" label={p.hours}>
          <input
            id="sp-hours"
            value={form.hours}
            maxLength={200}
            onChange={(e) => set("hours", e.target.value)}
            className={input10}
          />
        </Field>
        <Field
          id="sp-whatsapp"
          label={`${p.whatsapp} *`}
          hint={p.whatsappHint}
          error={errors.whatsapp}
        >
          <input
            id="sp-whatsapp"
            type="tel"
            value={form.whatsapp}
            maxLength={40}
            placeholder="+996 555 123 456"
            onChange={(e) => set("whatsapp", e.target.value)}
            aria-invalid={!!errors.whatsapp}
            className={input10}
          />
        </Field>
      </div>

      <div className="flex flex-col gap-1.5">
        <span id="sp-logo-label" className="text-[14px] font-semibold text-foreground">
          {p.logo}
        </span>
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-[12px] border border-border bg-background">
            {uploading ? (
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            ) : form.logo_url ? (
              <img src={form.logo_url} alt="" className="h-full w-full object-cover" />
            ) : (
              <ImagePlus className="h-6 w-6 text-muted-foreground" />
            )}
          </span>
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy}
            className={cn(
              dialogButton,
              "border border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {uploading
              ? staffTexts.admin.shop.uploading
              : form.logo_url
                ? p.logoReplace
                : p.logoUpload}
          </button>
          {form.logo_url ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                void removeShopMedia(uploaded.current);
                uploaded.current = [];
                setForm((s) => ({ ...s, logo_url: "" }));
              }}
              className={cn(dialogButton, "text-destructive hover:bg-destructive/10")}
            >
              {p.logoRemove}
            </button>
          ) : null}
          <input
            ref={input}
            type="file"
            accept="image/png,image/webp,image/jpeg"
            className="sr-only"
            tabIndex={-1}
            aria-labelledby="sp-logo-label"
            data-testid="shop-cabinet-logo-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void pick(file);
            }}
          />
        </div>
        {errors.logo ? (
          <p role="alert" className="text-[13px] text-destructive">
            {errors.logo}
          </p>
        ) : (
          <p className="text-[13px] text-muted-foreground">{p.logoHint}</p>
        )}
      </div>

      {(
        [
          ["description_ru", p.descriptionRu, "ru"],
          ["description_en", p.descriptionEn, "en"],
          ["description_ky", p.descriptionKy, "ky"],
        ] as const
      ).map(([key, label, lang]) => (
        <Field key={key} id={`sp-${key}`} label={label} hint={`${form[key].length}/2000`}>
          <textarea
            id={`sp-${key}`}
            lang={lang}
            rows={lang === "ru" ? 4 : 2}
            maxLength={2000}
            value={form[key]}
            onChange={(e) => set(key, e.target.value)}
            className={cn(dialogField, "resize-y")}
          />
        </Field>
      ))}

      <div>
        <button type="submit" disabled={busy} className={primary}>
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {p.save}
        </button>
      </div>
    </form>
  );
}

/* ---------------- The numbers ---------------- */

function StatsTab({ items }: { items: SellerItem[] }) {
  const s = t.stats;
  const total = (key: "views_30" | "requests_30" | "whatsapp_30") =>
    items.reduce((sum, x) => sum + Number(x[key] ?? 0), 0);
  if (items.length === 0) return <p className={dashed}>{s.empty}</p>;
  return (
    <div>
      <p className="mb-3 text-[14px] text-muted-foreground">{s.hint}</p>
      <div className={table.wrap}>
        <table className={table.table} data-testid="shop-cabinet-stats">
          <thead>
            <tr>
              <th className={table.th}>{s.item}</th>
              <th className={cn(table.th, "text-right")}>{s.views}</th>
              <th className={cn(table.th, "text-right")}>{s.requests}</th>
              <th className={cn(table.th, "text-right")}>{s.whatsapp}</th>
            </tr>
          </thead>
          <tbody>
            {items.map((x) => (
              <tr key={x.id} className={table.row}>
                <td className={table.td}>{x.title_ru}</td>
                <td className={cn(table.td, "text-right tabular-nums")}>{n(x.views_30)}</td>
                <td className={cn(table.td, "text-right tabular-nums")}>{n(x.requests_30)}</td>
                <td className={cn(table.td, "text-right tabular-nums")}>{n(x.whatsapp_30)}</td>
              </tr>
            ))}
            <tr className={table.row}>
              <td className={cn(table.td, "font-semibold")}>{s.total}</td>
              <td className={cn(table.td, "text-right font-semibold tabular-nums")}>
                {n(total("views_30"))}
              </td>
              <td className={cn(table.td, "text-right font-semibold tabular-nums")}>
                {n(total("requests_30"))}
              </td>
              <td className={cn(table.td, "text-right font-semibold tabular-nums")}>
                {n(total("whatsapp_30"))}
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  );
}
