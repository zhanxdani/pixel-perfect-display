import { ArrowLeftToLine, ImagePlus, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { dialogButton, dialogField } from "@/components/admin/AdminUi";
import { ItemStatusTag } from "@/components/admin/shop/ShopModeration";
import { FormAlert } from "@/components/auth/AuthForm";
import { SHOP_ICON_NAMES, SHOP_ICONS, shopIcon } from "@/components/shop/shopIcons";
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
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import { useRegions } from "@/lib/organizer";
import { useAdminPartners } from "@/lib/partners";
import {
  removeShopMedia,
  SHOP_PACK_KEYS,
  SHOP_PHOTO_LIMITS,
  ShopFileError,
  shopCategoryPayload,
  shopItemPayload,
  shopSellerPayload,
  uploadShopPhoto,
  useSaveShopCategory,
  useSaveShopItem,
  useSaveShopSeller,
  type AdminShopCategory,
  type AdminShopItem,
  type AdminShopSeller,
  type ShopCategoryPayload,
  type ShopItemPayload,
  type ShopSellerKind,
  type ShopSellerPayload,
} from "@/lib/shop";
import { useSellerSaveItem, type SellerItem } from "@/lib/shopCabinet";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.shop;
const message = (e: unknown) => errorText(e) || ru.auth.errors.generic;

/** «41, 42 , 43» → ["41", "42", "43"]. */
const list = (text: string) =>
  text
    .split(/[,;\n]/)
    .map((v) => v.trim())
    .filter(Boolean);

/** A dialog that keeps its last content while it animates closed. */
function Shell<T>({
  value,
  onClose,
  children,
}: {
  value: T | "new" | null;
  onClose: () => void;
  children: (shown: T | "new", registerClose: (fn: () => void) => void) => ReactNode;
}) {
  const [last, setLast] = useState(value);
  useEffect(() => {
    if (value) setLast(value);
  }, [value]);
  const shown = value ?? last;
  const close = useRef<() => void>(onClose);
  return (
    <Dialog open={!!value} onOpenChange={(v) => !v && close.current()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-[680px] overflow-y-auto rounded-[16px]">
        {shown
          ? children(shown, (fn) => {
              close.current = fn;
            })
          : null}
      </DialogContent>
    </Dialog>
  );
}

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

function Footer({
  busy,
  saving,
  isNew,
  onCancel,
}: {
  busy: boolean;
  saving: boolean;
  isNew: boolean;
  onCancel: () => void;
}) {
  return (
    <DialogFooter className="gap-2 sm:gap-2">
      <button
        type="button"
        onClick={onCancel}
        disabled={busy}
        className={cn(
          dialogButton,
          "border border-border bg-card text-foreground hover:bg-secondary",
        )}
      >
        {t.cancel}
      </button>
      <button
        type="submit"
        disabled={busy}
        className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
      >
        {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {isNew ? t.create : t.save}
      </button>
    </DialogFooter>
  );
}

function ActiveSwitch({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <label className="flex items-center justify-between gap-4 rounded-[12px] border border-border px-4 py-3">
      <span className="text-[14px] font-semibold text-foreground">{label}</span>
      <Switch checked={checked} onCheckedChange={onChange} />
    </label>
  );
}

/* ---------------- A shop ---------------- */

const EMPTY_SELLER: ShopSellerPayload = {
  name: "",
  kind: "both",
  city: "",
  address: "",
  region_id: "",
  logo_url: "",
  description_ru: "",
  description_en: "",
  description_ky: "",
  phone: "",
  whatsapp: "",
  telegram_chat_id: "",
  hours: "",
  partner_id: "",
  account: "",
  slug: "",
  is_active: true,
};

export function SellerDialog({
  value,
  onClose,
}: {
  value: AdminShopSeller | "new" | null;
  onClose: () => void;
}) {
  return (
    <Shell value={value} onClose={onClose}>
      {(shown, registerClose) => (
        <SellerForm
          key={shown === "new" ? "new" : shown.id}
          seller={shown === "new" ? null : shown}
          onClose={onClose}
          registerClose={registerClose}
        />
      )}
    </Shell>
  );
}

function SellerForm({
  seller,
  onClose,
  registerClose,
}: {
  seller: AdminShopSeller | null;
  onClose: () => void;
  registerClose: (fn: () => void) => void;
}) {
  const f = t.sellers.form;
  const save = useSaveShopSeller();
  const regions = useRegions();
  const partners = useAdminPartners();
  const [form, setForm] = useState<ShopSellerPayload>(
    seller ? shopSellerPayload(seller) : EMPTY_SELLER,
  );
  const [errors, setErrors] = useState<Partial<Record<"name" | "logo", string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploaded = useRef<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const set = <K extends keyof ShopSellerPayload>(key: K, v: ShopSellerPayload[K]) =>
    setForm((s) => ({ ...s, [key]: v }));

  const cancel = () => {
    if (save.isPending || uploading) return;
    void removeShopMedia(uploaded.current);
    onClose();
  };
  useEffect(() => {
    registerClose(cancel);
  });

  const pick = async (file: File) => {
    setErrors(({ logo: _logo, ...rest }) => rest);
    setUploading(true);
    try {
      const url = await uploadShopPhoto(file);
      // A logo uploaded earlier in this form and replaced again is not needed.
      void removeShopMedia(uploaded.current.filter((u) => u === form.logo_url));
      uploaded.current = [...uploaded.current.filter((u) => u !== form.logo_url), url];
      set("logo_url", url);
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
    const payload: ShopSellerPayload = {
      ...form,
      name: form.name.trim(),
      slug: form.slug.trim().toLowerCase(),
    };
    setForm(payload);
    if (!payload.name || payload.name.length > 80) {
      setErrors((s) => ({ ...s, name: f.nameRequired }));
      return;
    }
    save.mutate(
      { id: seller?.id ?? null, payload, previousLogo: seller?.logo_url ?? null },
      {
        onSuccess: () => {
          void removeShopMedia(uploaded.current.filter((u) => u !== payload.logo_url));
          uploaded.current = [];
          toast.success(seller ? t.saved : t.created);
          onClose();
        },
        onError: (err) => setFormError(message(err)),
      },
    );
  };

  const busy = save.isPending || uploading;
  const input10 = cn(dialogField, "h-10");

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="text-[20px]">
          {seller ? f.editTitle.replace("{name}", seller.name) : f.createTitle}
        </DialogTitle>
        <DialogDescription className="text-[14px]">{t.hint}</DialogDescription>
      </DialogHeader>
      {formError ? <FormAlert>{formError}</FormAlert> : null}

      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
        <Field id="ss-name" label={`${f.name} *`} error={errors.name}>
          <input
            id="ss-name"
            value={form.name}
            maxLength={80}
            onChange={(e) => {
              set("name", e.target.value);
              setErrors(({ name: _name, ...rest }) => rest);
            }}
            aria-invalid={!!errors.name}
            className={input10}
          />
        </Field>
        <Field id="ss-kind" label={f.kind}>
          <select
            id="ss-kind"
            value={form.kind}
            onChange={(e) => set("kind", e.target.value as ShopSellerKind)}
            className={input10}
          >
            {(["both", "rental", "shop"] as const).map((k) => (
              <option key={k} value={k}>
                {ru.shop.sellers.kind[k]}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ss-city" label={f.city}>
          <input
            id="ss-city"
            value={form.city}
            maxLength={80}
            placeholder={f.cityPlaceholder}
            onChange={(e) => set("city", e.target.value)}
            className={input10}
          />
        </Field>
        <Field id="ss-region" label={f.region}>
          <select
            id="ss-region"
            value={form.region_id}
            onChange={(e) => set("region_id", e.target.value)}
            className={input10}
          >
            <option value="">{f.regionNone}</option>
            {(regions.data ?? []).map((r) => (
              <option key={r.id} value={r.id}>
                {r.name_ru}
              </option>
            ))}
          </select>
        </Field>
        <Field id="ss-address" label={f.address}>
          <input
            id="ss-address"
            value={form.address}
            maxLength={200}
            placeholder={f.addressPlaceholder}
            onChange={(e) => set("address", e.target.value)}
            className={input10}
          />
        </Field>
        <Field id="ss-hours" label={f.hours}>
          <input
            id="ss-hours"
            value={form.hours}
            maxLength={200}
            placeholder={f.hoursPlaceholder}
            onChange={(e) => set("hours", e.target.value)}
            className={input10}
          />
        </Field>
      </div>

      <div className="flex flex-col gap-1.5">
        <span id="ss-logo-label" className="text-[14px] font-semibold text-foreground">
          {f.logo}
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
            {uploading ? t.uploading : form.logo_url ? f.logoReplace : f.logoUpload}
          </button>
          {form.logo_url ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                void removeShopMedia(uploaded.current.filter((u) => u === form.logo_url));
                uploaded.current = uploaded.current.filter((u) => u !== form.logo_url);
                set("logo_url", "");
              }}
              className={cn(dialogButton, "text-destructive hover:bg-destructive/10")}
            >
              {f.logoRemove}
            </button>
          ) : null}
          <input
            ref={input}
            type="file"
            accept="image/png,image/webp,image/jpeg"
            className="sr-only"
            tabIndex={-1}
            aria-labelledby="ss-logo-label"
            data-testid="shop-logo-input"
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
          <p className="text-[13px] text-muted-foreground">{f.logoHint}</p>
        )}
      </div>

      {(
        [
          ["description_ru", f.descriptionRu, "ru"],
          ["description_en", f.descriptionEn, "en"],
          ["description_ky", f.descriptionKy, "ky"],
        ] as const
      ).map(([key, label, lang]) => (
        <Field key={key} id={`ss-${key}`} label={label} hint={`${form[key].length}/2000`}>
          <textarea
            id={`ss-${key}`}
            lang={lang}
            rows={lang === "ru" ? 3 : 2}
            maxLength={2000}
            value={form[key]}
            onChange={(e) => set(key, e.target.value)}
            className={cn(dialogField, "resize-y")}
          />
        </Field>
      ))}

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ss-whatsapp" label={f.whatsapp} hint={f.whatsappHint}>
          <input
            id="ss-whatsapp"
            type="tel"
            value={form.whatsapp}
            maxLength={40}
            placeholder="+996 555 123 456"
            onChange={(e) => set("whatsapp", e.target.value)}
            className={input10}
          />
        </Field>
        <Field id="ss-phone" label={f.phone} hint={f.phoneHint}>
          <input
            id="ss-phone"
            type="tel"
            value={form.phone}
            maxLength={40}
            onChange={(e) => set("phone", e.target.value)}
            className={input10}
          />
        </Field>
        <Field id="ss-account" label={f.account} hint={f.accountHint}>
          <input
            id="ss-account"
            value={form.account}
            maxLength={254}
            autoCapitalize="none"
            spellCheck={false}
            placeholder={f.accountPlaceholder}
            onChange={(e) => set("account", e.target.value)}
            className={input10}
          />
        </Field>
        <Field id="ss-chat" label={f.chat} hint={f.chatHint}>
          <input
            id="ss-chat"
            inputMode="numeric"
            value={form.telegram_chat_id}
            maxLength={20}
            onChange={(e) => set("telegram_chat_id", e.target.value)}
            className={input10}
          />
        </Field>
        <Field id="ss-partner" label={f.partner}>
          <select
            id="ss-partner"
            value={form.partner_id}
            onChange={(e) => set("partner_id", e.target.value)}
            className={input10}
          >
            <option value="">{f.partnerNone}</option>
            {(partners.data ?? []).map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field id="ss-slug" label={f.slug} hint={f.slugHint}>
          <span className="flex items-center gap-1">
            <span className="text-[13px] text-muted-foreground">/shop/sellers/</span>
            <input
              id="ss-slug"
              value={form.slug}
              maxLength={60}
              autoCapitalize="none"
              spellCheck={false}
              onChange={(e) => set("slug", e.target.value.toLowerCase())}
              className={cn(input10, "flex-1")}
            />
          </span>
        </Field>
      </div>

      <ActiveSwitch
        label={f.active}
        checked={form.is_active}
        onChange={(v) => set("is_active", v)}
      />
      <Footer busy={busy} saving={save.isPending} isNew={!seller} onCancel={cancel} />
    </form>
  );
}

/* ---------------- A category ---------------- */

const EMPTY_CATEGORY: ShopCategoryPayload = {
  name_ru: "",
  name_en: "",
  name_ky: "",
  icon: "package",
  slug: "",
  is_active: true,
};

export function CategoryDialog({
  value,
  onClose,
}: {
  value: AdminShopCategory | "new" | null;
  onClose: () => void;
}) {
  return (
    <Shell value={value} onClose={onClose}>
      {(shown) => (
        <CategoryForm
          key={shown === "new" ? "new" : shown.id}
          category={shown === "new" ? null : shown}
          onClose={onClose}
        />
      )}
    </Shell>
  );
}

function CategoryForm({
  category,
  onClose,
}: {
  category: AdminShopCategory | null;
  onClose: () => void;
}) {
  const f = t.categories.form;
  const save = useSaveShopCategory();
  const [form, setForm] = useState<ShopCategoryPayload>(
    category ? shopCategoryPayload(category) : EMPTY_CATEGORY,
  );
  const [error, setError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const set = <K extends keyof ShopCategoryPayload>(key: K, v: ShopCategoryPayload[K]) =>
    setForm((s) => ({ ...s, [key]: v }));
  const Icon = shopIcon(form.icon);
  const input10 = cn(dialogField, "h-10");

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const payload = { ...form, name_ru: form.name_ru.trim(), slug: form.slug.trim().toLowerCase() };
    if (!payload.name_ru || payload.name_ru.length > 60) {
      setError(f.nameRequired);
      return;
    }
    save.mutate(
      { id: category?.id ?? null, payload },
      {
        onSuccess: () => {
          toast.success(category ? t.saved : t.created);
          onClose();
        },
        onError: (err) => setFormError(message(err)),
      },
    );
  };

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="text-[20px]">
          {category ? f.editTitle.replace("{name}", category.name_ru) : f.createTitle}
        </DialogTitle>
        <DialogDescription className="sr-only">{t.hint}</DialogDescription>
      </DialogHeader>
      {formError ? <FormAlert>{formError}</FormAlert> : null}
      <Field id="sc-name-ru" label={`${f.nameRu} *`} error={error ?? undefined}>
        <input
          id="sc-name-ru"
          value={form.name_ru}
          maxLength={60}
          onChange={(e) => {
            set("name_ru", e.target.value);
            setError(null);
          }}
          className={input10}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="sc-name-en" label={f.nameEn}>
          <input
            id="sc-name-en"
            lang="en"
            value={form.name_en}
            maxLength={60}
            onChange={(e) => set("name_en", e.target.value)}
            className={input10}
          />
        </Field>
        <Field id="sc-name-ky" label={f.nameKy}>
          <input
            id="sc-name-ky"
            lang="ky"
            value={form.name_ky}
            maxLength={60}
            onChange={(e) => set("name_ky", e.target.value)}
            className={input10}
          />
        </Field>
        <Field id="sc-icon" label={f.icon}>
          <span className="flex items-center gap-2">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-secondary text-primary">
              <Icon className="h-5 w-5" aria-hidden />
            </span>
            <select
              id="sc-icon"
              value={form.icon}
              onChange={(e) => set("icon", e.target.value)}
              className={cn(input10, "flex-1")}
            >
              {Object.keys(SHOP_ICONS).map((name) => (
                <option key={name} value={name}>
                  {SHOP_ICON_NAMES[name] ?? name}
                </option>
              ))}
            </select>
          </span>
        </Field>
        <Field id="sc-slug" label={f.slug} hint={f.slugHint}>
          <input
            id="sc-slug"
            value={form.slug}
            maxLength={40}
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => set("slug", e.target.value.toLowerCase())}
            className={input10}
          />
        </Field>
      </div>
      <ActiveSwitch
        label={f.active}
        checked={form.is_active}
        onChange={(v) => set("is_active", v)}
      />
      <Footer
        busy={save.isPending}
        saving={save.isPending}
        isNew={!category}
        onCancel={() => !save.isPending && onClose()}
      />
    </form>
  );
}

/**
 * Three choices in one track (role «radiogroup»: the arrows move between
 * them). The form's «Как предлагаете»: rent, sale or both.
 */
function OfferSwitch<K extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: K;
  options: { key: K; label: string }[];
  onChange: (key: K) => void;
}) {
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const move = (from: number, step: number) => {
    const i = (from + step + options.length) % options.length;
    onChange(options[i]!.key);
    buttons.current[i]?.focus();
  };
  return (
    <div className="flex flex-col gap-1.5">
      <span id="si-offer-label" className="text-[14px] font-semibold text-foreground">
        {label}
      </span>
      <div
        role="radiogroup"
        aria-labelledby="si-offer-label"
        className="grid grid-cols-3 gap-1 rounded-[12px] bg-secondary p-1"
      >
        {options.map((o, i) => {
          const on = o.key === value;
          return (
            <button
              key={o.key}
              ref={(el) => {
                buttons.current[i] = el;
              }}
              type="button"
              role="radio"
              aria-checked={on}
              tabIndex={on ? 0 : -1}
              onClick={() => onChange(o.key)}
              onKeyDown={(e) => {
                if (e.key === "ArrowRight" || e.key === "ArrowDown") {
                  e.preventDefault();
                  move(i, 1);
                } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
                  e.preventDefault();
                  move(i, -1);
                }
              }}
              className={cn(
                "min-h-10 rounded-[9px] px-2 py-1.5 text-[14px] font-semibold leading-tight transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary",
                on
                  ? "bg-primary text-primary-foreground shadow-sm"
                  : "text-muted-foreground hover:bg-card hover:text-foreground",
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ---------------- An item ---------------- */

const EMPTY_ITEM: ShopItemPayload = {
  seller_id: "",
  category_id: "",
  title_ru: "",
  title_en: "",
  title_ky: "",
  description_ru: "",
  description_en: "",
  description_ky: "",
  photos: [],
  rent_price_day: "",
  rent_deposit: "",
  rent_min_days: "1",
  sale_price: "",
  sizes: [],
  quantity: "",
  pack_items: [],
  match_words: [],
  slug: "",
  is_active: true,
};

/** «Спальник (спросите организатора…)» → «Спальник». */
const packLabel = (key: (typeof SHOP_PACK_KEYS)[number]) =>
  ru.ram.pack.items[key].split(/[:(]/)[0]!.trim();

/**
 * «Мой магазин»: the shop fills in the same form for its own thing. There is
 * no shop to choose and no address of the page; a new thing is a draft the
 * shop sends to the staff, and of a published one the title, texts, photos,
 * category and words wait for them (docs/shop.md, «Режим магазина»).
 */
export type ItemCabinet = {
  /** The shop's kind: a new thing starts as rent, sale or both (docs/shop.md, «Цены товара»). */
  kind?: ShopSellerKind | undefined;
  /** Requests reach the shop in Telegram: without it a thing is not sent. */
  telegramReady: boolean;
  /** The thing is saved as a draft; the shop connects Telegram, then sends it. */
  onNeedTelegram: () => void;
};

type ItemValue = AdminShopItem | SellerItem;

export function ItemDialog({
  value,
  sellers = [],
  categories,
  defaultSeller,
  cabinet,
  onClose,
}: {
  value: ItemValue | "new" | null;
  sellers?: AdminShopSeller[];
  categories: Pick<AdminShopCategory, "id" | "name_ru">[];
  defaultSeller?: string | undefined;
  cabinet?: ItemCabinet | undefined;
  onClose: () => void;
}) {
  return (
    <Shell value={value} onClose={onClose}>
      {(shown, registerClose) => (
        <ItemForm
          key={shown === "new" ? "new" : shown.id}
          item={shown === "new" ? null : shown}
          sellers={sellers}
          categories={categories}
          defaultSeller={defaultSeller}
          cabinet={cabinet}
          onClose={onClose}
          registerClose={registerClose}
        />
      )}
    </Shell>
  );
}

type ItemErrors = Partial<
  Record<"title" | "seller" | "category" | "rent" | "sale" | "photos", string>
>;

/**
 * «Как предлагаете» (docs/shop.md, «Цены товара»): only the prices of what the
 * thing is offered for are in the form. A new thing starts from the shop's
 * kind, a saved one from the prices it has; the prices of what is switched off
 * are sent empty.
 */
type Offer = "rent" | "sale" | "both";
const OFFER_OF_KIND: Record<ShopSellerKind, Offer> = { rental: "rent", shop: "sale", both: "both" };
const offerOfKind = (kind: ShopSellerKind | undefined): Offer =>
  kind ? OFFER_OF_KIND[kind] : "both";
const offerOfPrices = (p: ShopItemPayload): Offer | null => {
  const rent = !!p.rent_price_day.trim();
  const sale = !!p.sale_price.trim();
  return rent && sale ? "both" : rent ? "rent" : sale ? "sale" : null;
};

/** The form's start: a shop goes on from the changes it has already sent. */
function itemStart(item: ItemValue, cabinet: boolean): ShopItemPayload {
  const base = shopItemPayload(item as AdminShopItem);
  const e = cabinet ? item.pending_edit : null;
  if (!e) return base;
  return {
    ...base,
    category_id: e.category_id,
    title_ru: e.title_ru,
    title_en: e.title_en ?? "",
    title_ky: e.title_ky ?? "",
    description_ru: e.description_ru ?? "",
    description_en: e.description_en ?? "",
    description_ky: e.description_ky ?? "",
    photos: e.photos,
    match_words: e.match_words,
    pack_items: e.pack_items,
  };
}

function ItemForm({
  item,
  sellers,
  categories,
  defaultSeller,
  cabinet,
  onClose,
  registerClose,
}: {
  item: ItemValue | null;
  sellers: AdminShopSeller[];
  categories: Pick<AdminShopCategory, "id" | "name_ru">[];
  defaultSeller?: string | undefined;
  cabinet?: ItemCabinet | undefined;
  onClose: () => void;
  registerClose: (fn: () => void) => void;
}) {
  const f = t.items.form;
  const c = staffTexts.shopCabinet.form;
  const staffSave = useSaveShopItem();
  const shopSave = useSellerSaveItem();
  const save = cabinet ? shopSave : staffSave;
  const status = item?.status ?? (cabinet ? "draft" : "published");
  /** A shop sends a new, a draft or a rejected thing to the staff. */
  const canSubmit = !!cabinet && status !== "published" && status !== "pending";
  const [form, setForm] = useState<ShopItemPayload>(() =>
    item
      ? itemStart(item, !!cabinet)
      : { ...EMPTY_ITEM, seller_id: defaultSeller ?? (sellers.length === 1 ? sellers[0]!.id : "") },
  );
  const kindOf = (sellerId: string) =>
    cabinet ? cabinet.kind : sellers.find((s) => s.id === sellerId)?.kind;
  const [offer, setOffer] = useState<Offer>(
    () =>
      (item ? offerOfPrices(itemStart(item, !!cabinet)) : null) ??
      offerOfKind(kindOf(form.seller_id)),
  );
  // A new thing follows the shop picked until the switch is touched.
  const offerTouched = useRef(!!item);
  const rentOn = offer !== "sale";
  const saleOn = offer !== "rent";
  const [sizes, setSizes] = useState(item ? item.sizes.join(", ") : "");
  const [words, setWords] = useState(() =>
    (item ? itemStart(item, !!cabinet).match_words : []).join(", "),
  );
  const [errors, setErrors] = useState<ItemErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploaded = useRef<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const set = <K extends keyof ShopItemPayload>(key: K, v: ShopItemPayload[K]) =>
    setForm((s) => ({ ...s, [key]: v }));
  const clear = (key: keyof ItemErrors) => setErrors(({ [key]: _gone, ...rest }) => rest);

  const cancel = () => {
    if (save.isPending || uploading) return;
    void removeShopMedia(uploaded.current);
    onClose();
  };
  useEffect(() => {
    registerClose(cancel);
  });

  const pick = async (files: File[]) => {
    clear("photos");
    setUploading(true);
    try {
      for (const file of files) {
        const url = await uploadShopPhoto(file);
        uploaded.current.push(url);
        let kept = true;
        setForm((s) => {
          if (s.photos.length >= SHOP_PHOTO_LIMITS.maxPhotos) {
            kept = false;
            return s;
          }
          return { ...s, photos: [...s.photos, url] };
        });
        if (!kept) void removeShopMedia([url]);
      }
    } catch (e) {
      setErrors((s) => ({
        ...s,
        photos: e instanceof ShopFileError ? e.message : staffTexts.admin.home.uploadFailed,
      }));
    } finally {
      setUploading(false);
    }
  };

  const removePhoto = (url: string) => {
    // A photo uploaded in this form is not needed any more; a saved one goes when the form is saved.
    if (uploaded.current.includes(url)) {
      void removeShopMedia([url]);
      uploaded.current = uploaded.current.filter((u) => u !== url);
    }
    set(
      "photos",
      form.photos.filter((p) => p !== url),
    );
  };

  /** `send`: a shop's «Сохранить и отправить на проверку». */
  const submitForm = (send: boolean) => {
    setFormError(null);
    const payload: ShopItemPayload = {
      ...form,
      ...(rentOn ? {} : { rent_price_day: "", rent_deposit: "", rent_min_days: "1" }),
      ...(saleOn ? {} : { sale_price: "" }),
      title_ru: form.title_ru.trim(),
      slug: form.slug.trim().toLowerCase(),
      sizes: list(sizes),
      match_words: list(words),
    };
    const next: ItemErrors = {};
    if (!cabinet && !payload.seller_id) next.seller = f.sellerRequired;
    if (!payload.category_id) next.category = f.categoryRequired;
    if (payload.title_ru.length < 2 || payload.title_ru.length > 120) next.title = f.titleRequired;
    if (rentOn && !payload.rent_price_day.trim()) next.rent = f.rentRequired;
    if (saleOn && !payload.sale_price.trim()) next.sale = f.saleRequired;
    if (send && payload.photos.length === 0) next.photos = c.photoRequired;
    setErrors(next);
    if (Object.keys(next).length > 0) return;
    const done = () => {
      void removeShopMedia(uploaded.current.filter((u) => !payload.photos.includes(u)));
      uploaded.current = [];
      onClose();
    };
    const onError = (err: unknown) => setFormError(message(err));
    if (!cabinet) {
      staffSave.mutate(
        { id: item?.id ?? null, payload, previousPhotos: item?.photos ?? [] },
        {
          onSuccess: () => {
            toast.success(item ? t.saved : t.created);
            done();
          },
          onError,
        },
      );
      return;
    }
    // Without Telegram the thing is kept as a draft, and the shop is asked to connect the bot.
    const submit = send && cabinet.telegramReady;
    shopSave.mutate(
      { id: item?.id ?? null, payload, submit },
      {
        onSuccess: (saved) => {
          if (send && !submit) {
            toast.message(c.savedNeedTelegram);
            cabinet.onNeedTelegram();
          } else {
            toast.success(
              submit
                ? c.sent
                : saved.status === "draft" || saved.status === "rejected"
                  ? c.savedDraft
                  : saved.edit_status === "pending"
                    ? c.savedEdit
                    : t.saved,
            );
          }
          done();
        },
        onError,
      },
    );
  };
  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submitForm(false);
  };

  const busy = save.isPending || uploading;
  const input10 = cn(dialogField, "h-10");
  const number = (
    id: string,
    key: "rent_price_day" | "rent_deposit" | "rent_min_days" | "sale_price" | "quantity",
    error?: "rent" | "sale",
  ) => (
    <input
      id={id}
      inputMode="numeric"
      value={form[key]}
      maxLength={9}
      onChange={(e) => {
        set(key, e.target.value.replace(/[^\d]/g, ""));
        if (error) clear(error);
      }}
      aria-invalid={error ? !!errors[error] : undefined}
      className={input10}
    />
  );

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="text-[20px]">
          {item ? f.editTitle.replace("{name}", item.title_ru) : f.createTitle}
        </DialogTitle>
        <DialogDescription className={cabinet ? "text-[14px]" : "sr-only"}>
          {cabinet ? (status === "published" ? c.hintPublished : c.hintNew) : t.hint}
        </DialogDescription>
      </DialogHeader>
      {item ? <ItemStatusTag item={item} /> : null}
      {item?.reject_reason && (status === "rejected" || item.edit_status === "rejected") ? (
        <p
          data-testid="shop-item-reason"
          className="rounded-[12px] border border-destructive/30 bg-destructive/5 px-4 py-3 text-[14px] text-foreground"
        >
          <span className="font-semibold">
            {status === "rejected" ? c.rejectedReason : c.editRejectedReason}
          </span>{" "}
          {item.reject_reason}
        </p>
      ) : null}
      {!cabinet && item?.edit_status === "pending" ? (
        <p className="rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[14px] text-foreground">
          {f.hasPendingEdit}
        </p>
      ) : null}
      {formError ? <FormAlert>{formError}</FormAlert> : null}

      <div className="grid gap-4 sm:grid-cols-2">
        {cabinet ? null : (
          <Field id="si-seller" label={`${f.seller} *`} error={errors.seller}>
            <select
              id="si-seller"
              value={form.seller_id}
              onChange={(e) => {
                set("seller_id", e.target.value);
                clear("seller");
                if (!offerTouched.current) setOffer(offerOfKind(kindOf(e.target.value)));
              }}
              className={input10}
            >
              <option value="">{f.pick}</option>
              {sellers.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </Field>
        )}
        <Field id="si-category" label={`${f.category} *`} error={errors.category}>
          <select
            id="si-category"
            value={form.category_id}
            onChange={(e) => {
              set("category_id", e.target.value);
              clear("category");
            }}
            className={input10}
          >
            <option value="">{f.pick}</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name_ru}
              </option>
            ))}
          </select>
        </Field>
      </div>

      <Field id="si-title-ru" label={`${f.titleRu} *`} error={errors.title}>
        <input
          id="si-title-ru"
          value={form.title_ru}
          maxLength={120}
          onChange={(e) => {
            set("title_ru", e.target.value);
            clear("title");
          }}
          aria-invalid={!!errors.title}
          className={input10}
        />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="si-title-en" label={f.titleEn}>
          <input
            id="si-title-en"
            lang="en"
            value={form.title_en}
            maxLength={120}
            onChange={(e) => set("title_en", e.target.value)}
            className={input10}
          />
        </Field>
        <Field id="si-title-ky" label={f.titleKy}>
          <input
            id="si-title-ky"
            lang="ky"
            value={form.title_ky}
            maxLength={120}
            onChange={(e) => set("title_ky", e.target.value)}
            className={input10}
          />
        </Field>
      </div>
      <p className="-mt-2 text-[13px] text-muted-foreground">{f.titleHint}</p>

      <div className="flex flex-col gap-1.5">
        <span id="si-photos-label" className="text-[14px] font-semibold text-foreground">
          {f.photos}
        </span>
        <ul className="flex flex-wrap gap-2">
          {form.photos.map((url, i) => (
            <li
              key={url}
              className="group relative h-20 w-24 overflow-hidden rounded-[10px] border border-border bg-background"
            >
              <img src={url} alt="" className="h-full w-full object-cover" />
              <button
                type="button"
                onClick={() => removePhoto(url)}
                aria-label={f.photoRemove.replace("{n}", String(i + 1))}
                className="absolute right-1 top-1 inline-flex h-6 w-6 items-center justify-center rounded-full bg-foreground/70 text-card hover:bg-foreground"
              >
                <X className="h-3.5 w-3.5" />
              </button>
              {i > 0 ? (
                <button
                  type="button"
                  onClick={() => set("photos", [url, ...form.photos.filter((p) => p !== url)])}
                  aria-label={f.photoFirst.replace("{n}", String(i + 1))}
                  title={f.photoFirst.replace("{n}", String(i + 1))}
                  className="absolute left-1 top-1 inline-flex h-6 w-6 items-center justify-center rounded-full bg-foreground/70 text-card hover:bg-foreground"
                >
                  <ArrowLeftToLine className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </li>
          ))}
          {form.photos.length < SHOP_PHOTO_LIMITS.maxPhotos ? (
            <li>
              <button
                type="button"
                disabled={busy}
                onClick={() => input.current?.click()}
                className="flex h-20 w-24 flex-col items-center justify-center gap-1 rounded-[10px] border border-dashed border-border bg-card text-[12px] font-semibold text-muted-foreground hover:bg-secondary disabled:opacity-60"
              >
                {uploading ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <ImagePlus className="h-5 w-5" />
                )}
                {uploading ? t.uploading : f.photoAdd}
              </button>
            </li>
          ) : null}
        </ul>
        <input
          ref={input}
          type="file"
          multiple
          accept="image/png,image/webp,image/jpeg"
          className="sr-only"
          tabIndex={-1}
          aria-labelledby="si-photos-label"
          data-testid="shop-photo-input"
          onChange={(e) => {
            const files = [...(e.target.files ?? [])];
            e.target.value = "";
            if (files.length) void pick(files);
          }}
        />
        {errors.photos ? (
          <p role="alert" className="text-[13px] text-destructive">
            {errors.photos}
          </p>
        ) : (
          <p className="text-[13px] text-muted-foreground">{f.photosHint}</p>
        )}
      </div>

      <OfferSwitch
        label={f.offer}
        value={offer}
        options={[
          { key: "rent", label: f.offerRent },
          { key: "sale", label: f.offerSale },
          { key: "both", label: f.offerBoth },
        ]}
        onChange={(v) => {
          offerTouched.current = true;
          setOffer(v);
          if (v === "sale") clear("rent");
          if (v === "rent") clear("sale");
        }}
      />
      {rentOn && item?.rent_price_saved != null ? (
        <p
          className="-mt-1 rounded-[10px] bg-secondary px-3 py-2 text-[13px] text-muted-foreground"
          data-testid="rent-off-hint"
        >
          {f.rentOffHint}
        </p>
      ) : null}
      {/* Two to a row on a phone: the old four in a column were too long. */}
      <div className="-mt-1 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {rentOn ? (
          <>
            <Field id="si-rent" label={f.rentPrice} error={errors.rent}>
              {number("si-rent", "rent_price_day", "rent")}
            </Field>
            <Field id="si-deposit" label={f.rentDeposit}>
              {number("si-deposit", "rent_deposit")}
            </Field>
            <Field id="si-min-days" label={f.rentMinDays}>
              {number("si-min-days", "rent_min_days")}
            </Field>
          </>
        ) : null}
        {saleOn ? (
          <Field id="si-sale" label={f.salePrice} error={errors.sale}>
            {number("si-sale", "sale_price", "sale")}
          </Field>
        ) : null}
      </div>

      <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_160px]">
        <Field id="si-sizes" label={f.sizes} hint={f.sizesHint}>
          <input
            id="si-sizes"
            value={sizes}
            maxLength={300}
            onChange={(e) => setSizes(e.target.value)}
            className={input10}
          />
        </Field>
        <Field id="si-quantity" label={f.quantity} hint={f.quantityHint}>
          {number("si-quantity", "quantity")}
        </Field>
      </div>

      {(
        [
          ["description_ru", f.descriptionRu, "ru"],
          ["description_en", f.descriptionEn, "en"],
          ["description_ky", f.descriptionKy, "ky"],
        ] as const
      ).map(([key, label, lang]) => (
        <Field key={key} id={`si-${key}`} label={label} hint={`${form[key].length}/3000`}>
          <textarea
            id={`si-${key}`}
            lang={lang}
            rows={lang === "ru" ? 3 : 2}
            maxLength={3000}
            value={form[key]}
            onChange={(e) => set(key, e.target.value)}
            className={cn(dialogField, "resize-y")}
          />
        </Field>
      ))}

      <Field id="si-words" label={f.words} hint={f.wordsHint}>
        <input
          id="si-words"
          value={words}
          maxLength={600}
          onChange={(e) => setWords(e.target.value)}
          className={input10}
        />
      </Field>

      <fieldset className="flex flex-col gap-1.5">
        <legend className="text-[14px] font-semibold text-foreground">{f.pack}</legend>
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {SHOP_PACK_KEYS.map((key) => {
            const on = form.pack_items.includes(key);
            return (
              <button
                key={key}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  set(
                    "pack_items",
                    on ? form.pack_items.filter((k) => k !== key) : [...form.pack_items, key],
                  )
                }
                className={cn(
                  "h-8 rounded-full border px-3 text-[13px] font-medium transition-colors duration-150",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-secondary",
                )}
              >
                {packLabel(key)}
              </button>
            );
          })}
        </div>
        <p className="text-[13px] text-muted-foreground">{f.packHint}</p>
      </fieldset>

      {cabinet ? null : (
        <Field id="si-slug" label={f.slug} hint={f.slugHint}>
          <input
            id="si-slug"
            value={form.slug}
            maxLength={60}
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => set("slug", e.target.value.toLowerCase())}
            className={input10}
          />
        </Field>
      )}

      {/* «Show» is for a thing the staff have published. */}
      {status === "published" ? (
        <ActiveSwitch
          label={f.active}
          checked={form.is_active}
          onChange={(v) => set("is_active", v)}
        />
      ) : null}
      {canSubmit ? (
        <DialogFooter className="gap-2 sm:gap-2">
          <button
            type="button"
            onClick={cancel}
            disabled={busy}
            className={cn(
              dialogButton,
              "border border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {t.cancel}
          </button>
          <button
            type="submit"
            disabled={busy}
            data-testid="shop-item-save-draft"
            className={cn(
              dialogButton,
              "border border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {c.saveDraft}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={() => submitForm(true)}
            data-testid="shop-item-send"
            className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
          >
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {c.send}
          </button>
        </DialogFooter>
      ) : (
        <Footer busy={busy} saving={save.isPending} isNew={!item && !cabinet} onCancel={cancel} />
      )}
    </form>
  );
}
