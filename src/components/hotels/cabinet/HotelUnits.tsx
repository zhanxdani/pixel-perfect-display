import { BedDouble, Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Field, FormAlert, TextInput } from "@/components/auth/AuthForm";
import {
  AmenityPicker,
  BackButton,
  ConfirmDialog,
  Pills,
  Section,
  Translations,
} from "@/components/hotels/cabinet/fields";
import { SelectBox } from "@/components/hotels/SelectBox";
import { invalidProps, type FieldErrors } from "@/components/hotels/cabinet/forms";
import { rangeRu, som, somPer, upToGuestsRu } from "@/components/hotels/cabinet/words";
import { HotelPhotosField } from "@/components/hotels/HotelPhotosField";
import {
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
  smallButtonClass,
  textareaClass,
} from "@/components/hotels/styles";
import { Switch } from "@/components/ui/switch";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import {
  HOTEL_LIMITS,
  HOTEL_MEALS,
  HOTEL_UNIT_AMENITIES,
  HOTEL_UNIT_KINDS,
  hotelErrorMessage,
  hotelToday,
  hotelUnitPayload,
  PRICE_BASES,
  useDeleteHotelUnit,
  useDeleteUnitPrice,
  useSaveHotelUnit,
  useSaveUnitPrice,
  type HostHotel,
  type HotelMeals,
  type HotelUnit,
  type HotelUnitPayload,
  type UnitPrice,
} from "@/lib/hotelCabinet";
import { cn } from "@/lib/utils";

/*
 * The step «Места и цены» of a property (docs/hotels-plan.md, О3): the rooms,
 * beds, yurts, tents and pitches it rents out. A place is saved by its own
 * button, apart from the property; its special prices — at once.
 */

const t = staffTexts.hotelCabinet.units;

/** The places of a property; `edit` opens one of them, or a new one (null). */
export function HotelUnitList({
  hotel,
  edit,
}: {
  hotel: HostHotel;
  edit: (unit: string | null) => void;
}) {
  return (
    <Section title={staffTexts.hotelCabinet.form.steps.units}>
      <p className="-mt-3 text-[15px] text-muted-foreground">{t.lead}</p>
      {hotel.units.length ? (
        <ul className="flex flex-col gap-3">
          {hotel.units.map((u) => (
            <li key={u.id}>
              <UnitCard unit={u} onEdit={() => edit(u.id)} />
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-[12px] border border-dashed border-border px-4 py-5 text-[15px] text-muted-foreground">
          {t.empty}
        </p>
      )}
      <button
        type="button"
        onClick={() => edit(null)}
        className={cn(secondaryButtonClass, "self-start")}
      >
        <Plus className="h-4 w-4 text-primary" aria-hidden />
        {t.add}
      </button>
    </Section>
  );
}

function UnitCard({ unit: u, onEdit }: { unit: HotelUnit; onEdit: () => void }) {
  const remove = useDeleteHotelUnit();
  const [deleting, setDeleting] = useState(false);
  return (
    <article
      data-testid="hotel-unit"
      className={cn(
        "flex flex-col gap-3 rounded-[14px] border border-border p-4",
        !u.is_active && "bg-muted",
      )}
    >
      <div className="flex gap-3">
        <span className="flex h-14 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[10px] bg-muted text-muted-foreground">
          {u.photos[0] ? (
            <img src={u.photos[0]} alt="" loading="lazy" className="h-full w-full object-cover" />
          ) : (
            <BedDouble className="h-6 w-6" aria-hidden />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-[17px] font-bold leading-snug text-foreground">
            {u.title}
          </h3>
          <p className="mt-0.5 text-[14px] text-muted-foreground">
            {ru.hotels.unitKinds[u.kind]} × {u.quantity} · {upToGuestsRu(u.max_guests)}
            {u.min_nights > 1 ? ` · ${t.minNights.toLowerCase()}: ${u.min_nights}` : null}
          </p>
          <p className="mt-1 text-[15px] font-semibold text-foreground">
            {somPer(u.price, u.price_basis)}
            {u.meals !== "none" ? (
              <span className="font-normal text-muted-foreground">
                {" "}
                · {ru.hotels.meals[u.meals]}
              </span>
            ) : null}
          </p>
          {!u.is_active ? (
            <p className="mt-1 text-[14px] font-semibold text-muted-foreground">{t.off}</p>
          ) : null}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onEdit} className={smallButtonClass}>
          <Pencil className="h-4 w-4 text-primary" aria-hidden />
          {t.edit}
        </button>
        {!u.has_requests ? (
          <button type="button" onClick={() => setDeleting(true)} className={smallButtonClass}>
            <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
            {t.delete}
          </button>
        ) : null}
      </div>
      <ConfirmDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={t.deleteTitle.replace("{title}", u.title)}
        text={t.deleteText}
        confirm={t.delete}
        pending={remove.isPending}
        onConfirm={() =>
          // A promise, not callbacks: the place is gone by the time it is deleted.
          void remove.mutateAsync(u.id).then(
            () => toast.success(t.deleted),
            (e: unknown) => {
              setDeleting(false);
              toast.error(hotelErrorMessage(e));
            },
          )
        }
      />
    </article>
  );
}

/** The numbers as they are typed; checked when the place is saved. */
const RANGES = {
  quantity: HOTEL_LIMITS.quantity,
  max_guests: HOTEL_LIMITS.guests,
  min_nights: HOTEL_LIMITS.minNights,
  price: HOTEL_LIMITS.price,
} as const;
type NumberKey = keyof typeof RANGES;
const NUMBER_KEYS = Object.keys(RANGES) as NumberKey[];
type UnitFields = Omit<HotelUnitPayload, NumberKey> & Record<NumberKey, string>;

const fieldsOf = (p: HotelUnitPayload): UnitFields => ({
  ...p,
  quantity: String(p.quantity),
  max_guests: String(p.max_guests),
  min_nights: String(p.min_nights),
  price: p.price ? String(p.price) : "",
});

/** One place: a new one (`unitId` is null) stays open once saved, for its special prices. */
export function HotelUnitForm({
  hotel,
  unitId,
  onDirty,
  onClose,
}: {
  hotel: HostHotel;
  unitId: string | null;
  onDirty: (dirty: boolean) => void;
  onClose: () => void;
}) {
  const save = useSaveHotelUnit();
  const [id, setId] = useState(unitId);
  const unit = hotel.units.find((u) => u.id === id) ?? null;
  const [form, setForm] = useState<UnitFields>(() => fieldsOf(hotelUnitPayload(unit, hotel.kind)));
  const [saved, setSaved] = useState(form);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [leaving, setLeaving] = useState(false);

  // A photo on its way is a change too.
  const dirty = uploading || JSON.stringify(form) !== JSON.stringify(saved);
  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  const set = <K extends keyof UnitFields>(key: K, value: UnitFields[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const validate = (): FieldErrors => {
    const e: FieldErrors = {};
    const { unitTitleMin } = HOTEL_LIMITS;
    if (form.title.trim().length < unitTitleMin) e["title"] = t.errors.title;
    for (const key of ["title_en", "title_ky"] as const) {
      const title = form[key].trim();
      if (title && title.length < unitTitleMin) e[key] = t.errors.title;
    }
    for (const key of NUMBER_KEYS) {
      const [min, max] = RANGES[key];
      const n = Number(form[key]);
      if (!form[key] || n < min || n > max) {
        e[key] =
          key === "price"
            ? t.errors.price
            : t.errors.range.replace("{min}", String(min)).replace("{max}", String(max));
      }
    }
    return e;
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    if (uploading) return;
    setFormError(null);
    const found = validate();
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      // A folded translation opens with its error: focus it once it is there.
      requestAnimationFrame(() => document.getElementById(`unit-${first}`)?.focus());
      return;
    }
    const payload: HotelUnitPayload = {
      ...form,
      title: form.title.trim(),
      title_en: form.title_en.trim(),
      title_ky: form.title_ky.trim(),
      quantity: Number(form.quantity),
      max_guests: Number(form.max_guests),
      min_nights: Number(form.min_nights),
      price: Number(form.price),
    };
    save.mutate(
      { hotel: hotel.id, id, payload },
      {
        onSuccess: (result) => {
          setSaved(form);
          setId(result.id);
          toast.success(t.saved);
        },
        onError: (e) => setFormError(hotelErrorMessage(e)),
      },
    );
  };

  const number = (key: NumberKey, label: string) => (
    <Field id={`unit-${key}`} label={label} error={errors[key]}>
      <TextInput
        id={`unit-${key}`}
        inputMode="numeric"
        value={form[key]}
        onChange={(e) => set(key, e.target.value.replace(/\D/g, "").slice(0, 7))}
        {...invalidProps("unit", key, errors)}
      />
    </Field>
  );
  const onBusy = useCallback((busy: boolean) => setUploading(busy), []);

  return (
    <div className="flex flex-col gap-5" data-testid="hotel-unit-form">
      <BackButton onClick={() => (dirty ? setLeaving(true) : onClose())}>{t.back}</BackButton>
      <Section title={saved.title && id ? saved.title : t.newTitle}>
        <form noValidate onSubmit={onSubmit} className="flex flex-col gap-6">
          <Pills
            name="unit-kind"
            legend={t.kind}
            options={HOTEL_UNIT_KINDS}
            value={form.kind}
            labels={ru.hotels.unitKinds}
            onChange={(kind) => set("kind", kind)}
          />
          <Field id="unit-title" label={t.title} error={errors["title"]}>
            <TextInput
              id="unit-title"
              value={form.title}
              maxLength={HOTEL_LIMITS.titleMax}
              placeholder={t.titlePlaceholder}
              onChange={(e) => set("title", e.target.value)}
              {...invalidProps("unit", "title", errors)}
            />
          </Field>
          <div className="grid gap-5 sm:grid-cols-3">
            {number("quantity", t.quantity)}
            {number("max_guests", t.maxGuests)}
            {number("min_nights", t.minNights)}
          </div>
          <Pills
            name="unit-basis"
            legend={t.basis}
            hint={t.basisHint}
            options={PRICE_BASES}
            value={form.price_basis}
            labels={t.bases}
            onChange={(basis) => set("price_basis", basis)}
          />
          <div className="grid gap-5 sm:grid-cols-2">
            {number("price", t.price)}
            <Field id="unit-meals" label={t.meals}>
              <SelectBox>
                <select
                  id="unit-meals"
                  value={form.meals}
                  className={selectClass}
                  onChange={(e) => set("meals", e.target.value as HotelMeals)}
                >
                  {HOTEL_MEALS.map((m) => (
                    <option key={m} value={m}>
                      {ru.hotels.meals[m]}
                    </option>
                  ))}
                </select>
              </SelectBox>
            </Field>
          </div>
          <Field id="unit-description" label={t.description}>
            <textarea
              id="unit-description"
              rows={3}
              value={form.description}
              maxLength={HOTEL_LIMITS.unitDescriptionMax}
              placeholder={t.descriptionPlaceholder}
              className={textareaClass}
              onChange={(e) => set("description", e.target.value)}
            />
          </Field>
          <AmenityPicker
            label={t.amenities}
            options={HOTEL_UNIT_AMENITIES}
            value={form.amenities}
            onChange={(amenities) => set("amenities", amenities)}
          />
          <HotelPhotosField
            id="unit-photos"
            label={t.photos}
            hint={t.photosHint}
            photos={form.photos}
            saved={saved.photos}
            max={HOTEL_LIMITS.unitPhotos}
            onBusy={onBusy}
            onChange={(photos) => set("photos", photos)}
          />
          <Translations
            prefix="unit"
            value={form}
            errors={errors}
            descriptionMax={HOTEL_LIMITS.unitDescriptionMax}
            onChange={set}
          />
          <div className="flex items-start justify-between gap-4 rounded-[12px] border border-border px-4 py-3">
            <label htmlFor="unit-active" className="min-w-0">
              <span className="block text-[15px] font-semibold text-foreground">{t.active}</span>
              <span className="block text-[14px] text-muted-foreground">{t.activeHint}</span>
            </label>
            <Switch
              id="unit-active"
              className="mt-1"
              checked={form.is_active}
              onCheckedChange={(on) => set("is_active", on)}
            />
          </div>
          {formError ? <FormAlert>{formError}</FormAlert> : null}
          <button
            type="submit"
            disabled={save.isPending || uploading}
            className={cn(primaryButtonClass, "self-start")}
          >
            {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {t.save}
          </button>
        </form>
      </Section>
      {unit ? <UnitPrices unit={unit} /> : null}
      <ConfirmDialog
        open={leaving}
        onOpenChange={setLeaving}
        title={staffTexts.hotelCabinet.form.leave.title}
        text={staffTexts.hotelCabinet.form.leave.text}
        confirm={staffTexts.hotelCabinet.form.leave.leave}
        cancel={staffTexts.hotelCabinet.form.leave.stay}
        onConfirm={onClose}
      />
    </div>
  );
}

const NO_PRICE = { from: "", to: "", value: "" };

/** «Особые цены»: other prices for a period; each is saved at once. */
function UnitPrices({ unit }: { unit: HotelUnit }) {
  const p = t.prices;
  const save = useSaveUnitPrice();
  const remove = useDeleteUnitPrice();
  const today = hotelToday();
  const [form, setForm] = useState(NO_PRICE);
  /** The price being changed; null: a new one. */
  const [editing, setEditing] = useState<string | null>(null);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);

  const set = (key: keyof typeof NO_PRICE, value: string) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
    setFormError(null);
  };
  const reset = () => {
    setForm(NO_PRICE);
    setEditing(null);
    setErrors({});
    setFormError(null);
  };
  const edit = (price: UnitPrice) => {
    reset();
    setEditing(price.id);
    setForm({ from: price.starts_on, to: price.ends_on, value: String(price.price) });
    document.getElementById("price-value")?.focus();
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setFormError(null);
    const found: FieldErrors = {};
    const { from, to } = form;
    if (!from) found["from"] = p.dates;
    if (!to) found["to"] = p.dates;
    else if (from && to < from) found["to"] = p.order;
    else if (to < today) found["to"] = p.past;
    const value = Number(form.value);
    if (value < HOTEL_LIMITS.price[0] || value > HOTEL_LIMITS.price[1])
      found["value"] = t.errors.price;
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`price-${first}`)?.focus();
      return;
    }
    save.mutate(
      { unit: unit.id, id: editing, from, to, price: value },
      {
        onSuccess: () => {
          reset();
          toast.success(p.added);
        },
        onError: (e) => setFormError(hotelErrorMessage(e)),
      },
    );
  };

  const drop = (price: UnitPrice) =>
    remove.mutate(price.id, {
      onSuccess: () => {
        if (editing === price.id) reset();
        toast.success(p.deleted);
      },
      onError: (e) => toast.error(hotelErrorMessage(e)),
    });

  const date = (key: "from" | "to", label: string) => (
    <Field id={`price-${key}`} label={label} error={errors[key]}>
      <TextInput
        id={`price-${key}`}
        type="date"
        min={key === "to" && form.from > today ? form.from : editing ? undefined : today}
        value={form[key]}
        onChange={(e) => set(key, e.target.value)}
        className="min-w-0 appearance-none"
        {...invalidProps("price", key, errors)}
      />
    </Field>
  );

  return (
    <Section title={p.title}>
      <p className="-mt-3 text-[15px] text-muted-foreground">{p.lead}</p>
      {unit.prices.length ? (
        <ul className="flex flex-col divide-y divide-border rounded-[12px] border border-border">
          {unit.prices.map((price) => {
            const dates = rangeRu(price.starts_on, price.ends_on);
            return (
              <li
                key={price.id}
                data-testid="hotel-price"
                className={cn(
                  "flex items-center gap-2 px-4 py-2.5",
                  price.ends_on < today && "opacity-60",
                  editing === price.id && "bg-secondary",
                )}
              >
                <span className="min-w-0 flex-1 text-[15px] text-foreground">
                  {dates} <b className="whitespace-nowrap">{som(price.price)}</b>
                </span>
                <button
                  type="button"
                  aria-label={p.edit.replace("{dates}", dates)}
                  onClick={() => edit(price)}
                  className={cn(smallButtonClass, "w-11 px-0 lg:w-10")}
                >
                  <Pencil className="h-4 w-4 text-primary" aria-hidden />
                </button>
                <button
                  type="button"
                  aria-label={p.delete.replace("{dates}", dates)}
                  disabled={remove.isPending}
                  onClick={() => drop(price)}
                  className={cn(smallButtonClass, "w-11 px-0 lg:w-10")}
                >
                  <Trash2 className="h-4 w-4 text-destructive" aria-hidden />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <form noValidate onSubmit={onSubmit} className="flex flex-col gap-4">
        <div className="grid gap-4 sm:grid-cols-3">
          {date("from", p.from)}
          {date("to", p.to)}
          <Field id="price-value" label={p.price} error={errors["value"]}>
            <TextInput
              id="price-value"
              inputMode="numeric"
              value={form.value}
              onChange={(e) => set("value", e.target.value.replace(/\D/g, "").slice(0, 7))}
              {...invalidProps("price", "value", errors)}
            />
          </Field>
        </div>
        {formError ? <FormAlert>{formError}</FormAlert> : null}
        <div className="flex flex-wrap gap-2">
          <button type="submit" disabled={save.isPending} className={secondaryButtonClass}>
            {save.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : editing ? null : (
              <Plus className="h-4 w-4 text-primary" aria-hidden />
            )}
            {editing ? p.save : p.add}
          </button>
          {editing ? (
            <button type="button" onClick={reset} className={secondaryButtonClass}>
              {p.cancel}
            </button>
          ) : null}
        </div>
      </form>
    </Section>
  );
}
