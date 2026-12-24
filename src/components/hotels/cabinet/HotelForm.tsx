import { useBlocker } from "@tanstack/react-router";
import { ExternalLink, Loader2, Send } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { Field, FormAlert, TextInput } from "@/components/auth/AuthForm";
import {
  AmenityPicker,
  BackButton,
  ConfirmDialog,
  Counter,
  Pills,
  Section,
  Translations,
} from "@/components/hotels/cabinet/fields";
import { invalidProps, useShowChosen, type FieldErrors } from "@/components/hotels/cabinet/forms";
import { HotelUnitForm, HotelUnitList } from "@/components/hotels/cabinet/HotelUnits";
import { HOTEL_STEPS, type HotelStep } from "@/components/hotels/cabinet/search";
import { HotelPhotosField } from "@/components/hotels/HotelPhotosField";
import {
  noteClass,
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
  textareaClass,
} from "@/components/hotels/styles";
import { SelectBox } from "@/components/hotels/SelectBox";
import { Checkbox } from "@/components/ui/checkbox";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import {
  ALL_MONTHS,
  HOTEL_AMENITIES,
  HOTEL_KINDS,
  HOTEL_LIMITS,
  hotelErrorMessage,
  hotelPayload,
  parsePoint,
  pointText,
  useSaveHotel,
  useSubmitHotel,
  whatsappValid,
  type HostHotel,
  type HotelPayload,
} from "@/lib/hotelCabinet";
import { useRegions } from "@/lib/organizer";
import { useLocations } from "@/lib/tours";
import { cn } from "@/lib/utils";

const t = staffTexts.hotelCabinet.form;

/** The step a field is on: an error there opens it. */
const STEP_OF: Record<string, HotelStep> = {
  title: "what",
  title_en: "what",
  title_ky: "what",
  region_id: "where",
  point: "where",
  check_in_time: "rules",
  check_out_time: "rules",
  season_months: "rules",
  whatsapp: "rules",
};
const stepOf = (key: string): HotelStep => STEP_OF[key] ?? "what";

const MONTHS = ALL_MONTHS.map((m) =>
  new Intl.DateTimeFormat("ru-RU", { month: "short" })
    .format(new Date(2026, m - 1, 1))
    .replace(".", ""),
);

/** The form's fields: the point is kept as it is typed. */
type Fields = Omit<HotelPayload, "lat" | "lng"> & { point: string };
const fieldsOf = (hotel: HostHotel | null, regionId: string): Fields => {
  const { lat, lng, ...rest } = hotelPayload(hotel, regionId);
  return { ...rest, point: pointText(lat, lng) };
};

/** Where the form is in the address: the same page and property, maybe another step. */
type Place = {
  pathname: string;
  /** `host`: the owner the team works for (О4). */
  search: { tab?: string; host?: string; hotel?: string; step?: string };
};

/**
 * The form of a property in steps (docs/hotels-plan.md, О3): what it is →
 * where → places and prices → photos → rules. A new one becomes a draft after
 * «Где»: places are added to a saved property. `host`: the owner the staff
 * works for (О4 opens the same form from the panel).
 */
export function HotelForm({
  hotel,
  made = false,
  regionId,
  step,
  host,
  onStep,
  onCreated,
  onClose,
}: {
  hotel: HostHotel | null;
  /** This form has made it: the address of a new property is its own as well. */
  made?: boolean;
  /** The owner's region: a new property starts with it. */
  regionId: string;
  step: HotelStep;
  host?: string;
  onStep: (step: HotelStep) => void;
  onCreated: (id: string) => void;
  onClose: () => void;
}) {
  const save = useSaveHotel(host);
  const submit = useSubmitHotel();
  const [form, setForm] = useState<Fields>(() => fieldsOf(hotel, regionId));
  const [saved, setSaved] = useState(form);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  /** The place being edited: its id, or null for a new one. */
  const [unit, setUnit] = useState<{ id: string | null } | null>(null);
  const [unitDirty, setUnitDirty] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  const missingRef = useRef<HTMLDivElement>(null);
  /** The field to focus once its step is open. */
  const focus = useRef<string | null>(null);

  // A new property has only its first two steps: the rest needs a saved one.
  const current: HotelStep = !hotel && step !== "where" ? "what" : step;
  const index = HOTEL_STEPS.indexOf(current);
  const last = index === HOTEL_STEPS.length - 1;
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const busy = save.isPending || submit.isPending;
  const canSubmit = !!hotel && (hotel.status === "draft" || hotel.status === "rejected");

  /* ---- Leaving with unsaved changes ---- */

  // Read when a navigation starts, which may be before the next render.
  const unsaved = useRef({ form: false, unit: false });
  useEffect(() => {
    // A photo on its way is a change too.
    unsaved.current = { form: dirty || uploading, unit: unitDirty };
  }, [dirty, uploading, unitDirty]);
  const blocker = useBlocker({
    withResolver: true,
    enableBeforeUnload: () => unsaved.current.form || unsaved.current.unit,
    shouldBlockFn: ({ current: from, next }) => {
      const [a, b] = [from as Place, next as Place];
      const idOf = ({ search }: Place) =>
        made && hotel && search.hotel === "new" ? hotel.id : search.hotel;
      const same =
        a.pathname === b.pathname &&
        a.search.host === b.search.host &&
        idOf(a) === idOf(b) &&
        !b.search.tab;
      // The steps keep what is typed; a place in work is closed by leaving its step.
      if (same)
        return unsaved.current.unit && (a.search.step ?? "what") !== (b.search.step ?? "what");
      return unsaved.current.form || unsaved.current.unit;
    },
  });

  /* ---- Steps ---- */

  const steps = useShowChosen(current);
  const shownStep = useRef(current);
  useEffect(() => {
    if (shownStep.current !== current) {
      shownStep.current = current;
      setUnit(null);
      top.current?.scrollIntoView({ block: "start" });
    }
    if (focus.current) {
      const field = document.getElementById(`hotel-${focus.current}`);
      if (field) {
        focus.current = null;
        field.focus();
      }
    }
  }, [current, errors]);

  const set = <K extends keyof Fields>(key: K, value: Fields[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };
  const onBusy = useCallback((value: boolean) => setUploading(value), []);

  const validate = (): FieldErrors => {
    const e: FieldErrors = {};
    if (form.title.trim().length < HOTEL_LIMITS.titleMin) e["title"] = t.errors.title;
    for (const key of ["title_en", "title_ky"] as const) {
      const title = form[key].trim();
      if (title && title.length < HOTEL_LIMITS.titleMin) e[key] = t.errors.title;
    }
    if (!form.region_id) e["region_id"] = t.errors.region_id;
    if (form.point.trim() && !parsePoint(form.point)) e["point"] = t.errors.point;
    for (const key of ["check_in_time", "check_out_time"] as const)
      if (!/^\d{2}:\d{2}$/.test(form[key])) e[key] = t.errors.time;
    if (!form.season_months.length) e["season_months"] = t.errors.season_months;
    if (form.whatsapp.trim() && !whatsappValid(form.whatsapp)) e["whatsapp"] = t.errors.whatsapp;
    return e;
  };

  /** Shows the errors and opens the step of the first; true when there are none. */
  const passes = (found: FieldErrors): boolean => {
    setErrors(found);
    const first = Object.keys(found)[0];
    if (!first) return true;
    focus.current = first;
    if (stepOf(first) !== current) {
      toast.error(t.invalid);
      onStep(stepOf(first));
    }
    return false;
  };

  /** Saves the property, then does what the button was for. */
  const saveThen = (after: (id: string) => void, quiet = false) => {
    setFormError(null);
    if (uploading || !passes(validate())) return;
    const { point, ...rest } = form;
    const at = parsePoint(point);
    const payload: HotelPayload = {
      ...rest,
      title: rest.title.trim(),
      title_en: rest.title_en.trim(),
      title_ky: rest.title_ky.trim(),
      whatsapp: rest.whatsapp.trim(),
      lat: at?.lat ?? null,
      lng: at?.lng ?? null,
    };
    save.mutate(
      { id: hotel?.id ?? null, payload },
      {
        onSuccess: (result) => {
          setSaved(form);
          unsaved.current = { ...unsaved.current, form: false };
          if (!quiet) {
            toast.success(
              result.status === "draft"
                ? t.savedDraft
                : result.status === "published" && result.edited_after_review
                  ? t.savedReview
                  : t.saved,
            );
          }
          after(result.id);
        },
        onError: (e) => setFormError(hotelErrorMessage(e)),
      },
    );
  };

  /** A new property is saved on «Где»; before it «Дальше» only checks the step. */
  const saves = hotel ? dirty : current === "where";
  const next = () => {
    const following = HOTEL_STEPS[index + 1];
    if (!following) return;
    if (saves) {
      saveThen((id) => (hotel ? onStep(following) : onCreated(id)));
      return;
    }
    if (!hotel) {
      const here = Object.entries(validate()).filter(([key]) => stepOf(key) === current);
      if (!passes(Object.fromEntries(here))) return;
    }
    onStep(following);
  };

  const missing = canSubmit
    ? [
        form.description.trim().length < HOTEL_LIMITS.descriptionToSubmit
          ? { text: t.missing.description, step: "what" as const, focus: "description" }
          : null,
        form.photos.length < HOTEL_LIMITS.photosToSubmit
          ? { text: t.missing.photos, step: "photos" as const, focus: "photos" }
          : null,
        hotel.units.some((u) => u.is_active)
          ? null
          : { text: t.missing.units, step: "units" as const, focus: null },
      ].filter((m) => m !== null)
    : [];

  const send = () => {
    if (missing.length) {
      missingRef.current?.focus();
      return;
    }
    const go = (id: string) =>
      submit.mutate(id, {
        onSuccess: () => {
          toast.success(staffTexts.hotelCabinet.list.submitted);
          onClose();
        },
        onError: (e) => setFormError(hotelErrorMessage(e)),
      });
    if (dirty) saveThen(go, true);
    else if (hotel) go(hotel.id);
  };

  const editingUnit = current === "units" && hotel ? unit : null;
  const note = !hotel
    ? null
    : hotel.status === "published"
      ? t.reviewNote
      : hotel.status === "pending"
        ? t.pendingNote
        : hotel.status === "rejected" && hotel.reject_reason
          ? t.rejectedNote.replace("{reason}", hotel.reject_reason)
          : null;

  return (
    <div
      ref={top}
      className="mx-auto flex max-w-3xl scroll-mt-24 flex-col gap-5"
      data-testid="hotel-form"
    >
      <BackButton onClick={onClose}>{t.back}</BackButton>
      <h1 className="h2-display break-words text-foreground">
        {hotel ? saved.title || hotel.title : t.newTitle}
      </h1>
      {note ? <p className={cn(noteClass, "break-words")}>{note}</p> : null}

      <nav
        ref={steps}
        aria-label={t.stepsLabel}
        className="-mx-4 overflow-x-auto px-4 md:mx-0 md:px-0"
      >
        <ol className="flex gap-2 pb-1">
          {HOTEL_STEPS.map((s, i) => (
            <li key={s} className="shrink-0">
              <button
                type="button"
                aria-current={s === current ? "step" : undefined}
                disabled={!hotel && i > 1}
                onClick={() => {
                  // «Где» of a new property only after a proper «Что это».
                  if (!hotel && i === 1 && current === "what") next();
                  else if (s !== current) onStep(s);
                }}
                className={cn(
                  "inline-flex h-11 items-center rounded-full border px-4 text-[14px] font-semibold transition-colors duration-150 disabled:opacity-50",
                  s === current
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground enabled:hover:bg-secondary",
                )}
              >
                {t.steps[s]}
              </button>
            </li>
          ))}
        </ol>
      </nav>

      {current === "what" ? (
        <WhatStep form={form} errors={errors} set={set} />
      ) : current === "where" ? (
        <WhereStep form={form} errors={errors} set={set} />
      ) : current === "rules" ? (
        <RulesStep form={form} errors={errors} set={set} />
      ) : null}
      {current === "units" && hotel ? (
        editingUnit ? (
          <HotelUnitForm
            key={editingUnit.id ?? "new"}
            hotel={hotel}
            unitId={editingUnit.id}
            onDirty={setUnitDirty}
            onClose={() => setUnit(null)}
          />
        ) : (
          <HotelUnitList hotel={hotel} edit={(id) => setUnit({ id })} />
        )
      ) : null}
      {/* Always here: photos not saved yet are deleted when their field closes. */}
      <div hidden={current !== "photos"}>
        <Section title={t.steps.photos}>
          <HotelPhotosField
            id="hotel-photos"
            label={t.photosLabel}
            hint={t.photosHint}
            photos={form.photos}
            saved={saved.photos}
            max={HOTEL_LIMITS.photos}
            onBusy={onBusy}
            onChange={(photos) => set("photos", photos)}
          />
        </Section>
      </div>

      {last && missing.length ? (
        <div
          ref={missingRef}
          tabIndex={-1}
          data-testid="hotel-missing"
          className="rounded-[14px] border border-warning/30 bg-warning/10 p-4 focus-visible:outline focus-visible:outline-2 focus-visible:outline-warning"
        >
          <p className="text-[15px] font-semibold text-foreground">{t.missingTitle}</p>
          <ul className="mt-2 flex flex-col items-start gap-1">
            {missing.map((m) => (
              <li key={m.text}>
                <button
                  type="button"
                  onClick={() => {
                    focus.current = m.focus;
                    onStep(m.step);
                  }}
                  className="min-h-11 text-left text-[15px] font-semibold text-primary hover:underline lg:min-h-8"
                >
                  {m.text}
                </button>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {formError ? <FormAlert>{formError}</FormAlert> : null}

      {editingUnit ? null : (
        <div className="flex flex-wrap items-center gap-2">
          {index > 0 ? (
            <button
              type="button"
              onClick={() => onStep(HOTEL_STEPS[index - 1]!)}
              className={secondaryButtonClass}
            >
              {t.prev}
            </button>
          ) : null}
          {last ? (
            <>
              <button
                type="button"
                disabled={busy || uploading || !dirty}
                onClick={() => saveThen(() => undefined)}
                className={canSubmit ? secondaryButtonClass : primaryButtonClass}
              >
                {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
                {t.save}
              </button>
              {canSubmit ? (
                <button
                  type="button"
                  disabled={busy || uploading}
                  onClick={send}
                  className={primaryButtonClass}
                >
                  {submit.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Send className="h-4 w-4" aria-hidden />
                  )}
                  {t.submit}
                </button>
              ) : null}
            </>
          ) : (
            <button
              type="button"
              disabled={busy || uploading}
              onClick={next}
              className={primaryButtonClass}
            >
              {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
              {saves ? t.saveNext : t.next}
            </button>
          )}
        </div>
      )}

      <ConfirmDialog
        open={blocker.status === "blocked"}
        onOpenChange={(open) => !open && blocker.reset?.()}
        title={t.leave.title}
        text={t.leave.text}
        confirm={t.leave.leave}
        cancel={t.leave.stay}
        onConfirm={() => blocker.proceed?.()}
      />
    </div>
  );
}

type StepProps = {
  form: Fields;
  errors: FieldErrors;
  set: <K extends keyof Fields>(key: K, value: Fields[K]) => void;
};

function WhatStep({ form, errors, set }: StepProps) {
  return (
    <Section title={t.steps.what}>
      <Pills
        name="hotel-kind"
        legend={t.kind}
        options={HOTEL_KINDS}
        value={form.kind}
        labels={ru.hotels.kinds}
        onChange={(kind) => set("kind", kind)}
      />
      <Field id="hotel-title" label={t.title} error={errors["title"]}>
        <TextInput
          id="hotel-title"
          value={form.title}
          maxLength={HOTEL_LIMITS.titleMax}
          placeholder={t.titlePlaceholder}
          onChange={(e) => set("title", e.target.value)}
          {...invalidProps("hotel", "title", errors)}
        />
      </Field>
      <Field id="hotel-description" label={t.description} hint={t.descriptionHint}>
        <textarea
          id="hotel-description"
          rows={6}
          value={form.description}
          maxLength={HOTEL_LIMITS.descriptionMax}
          placeholder={t.descriptionPlaceholder}
          className={textareaClass}
          onChange={(e) => set("description", e.target.value)}
        />
        <Counter text={form.description} max={HOTEL_LIMITS.descriptionMax} />
      </Field>
      <AmenityPicker
        label={t.amenities}
        options={HOTEL_AMENITIES}
        value={form.amenities}
        onChange={(amenities) => set("amenities", amenities)}
      />
      <Translations
        prefix="hotel"
        value={form}
        errors={errors}
        descriptionMax={HOTEL_LIMITS.descriptionMax}
        onChange={set}
      />
    </Section>
  );
}

function WhereStep({ form, errors, set }: StepProps) {
  const regions = useRegions();
  const locations = useLocations();
  const near = (locations.data ?? []).filter((l) => l.region_id === form.region_id);
  const point = parsePoint(form.point);
  return (
    <Section title={t.steps.where}>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="hotel-region_id" label={t.region} error={errors["region_id"]}>
          <SelectBox>
            <select
              id="hotel-region_id"
              value={form.region_id}
              className={selectClass}
              onChange={(e) => {
                set("region_id", e.target.value);
                // A place of another region does not fit any more.
                set("location_id", "");
              }}
              {...invalidProps("hotel", "region_id", errors)}
            >
              <option value="">{t.regionPick}</option>
              {(regions.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name_ru}
                </option>
              ))}
            </select>
          </SelectBox>
        </Field>
        {near.length ? (
          <Field id="hotel-location_id" label={t.location} hint={t.locationHint}>
            <SelectBox>
              <select
                id="hotel-location_id"
                value={form.location_id}
                className={selectClass}
                onChange={(e) => set("location_id", e.target.value)}
              >
                <option value="">{t.locationNone}</option>
                {near.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name_ru}
                  </option>
                ))}
              </select>
            </SelectBox>
          </Field>
        ) : null}
      </div>
      <Field id="hotel-place" label={t.place} hint={t.placeHint}>
        <TextInput
          id="hotel-place"
          value={form.place}
          maxLength={HOTEL_LIMITS.placeMax}
          placeholder={t.placePlaceholder}
          onChange={(e) => set("place", e.target.value)}
        />
      </Field>
      <Field id="hotel-address" label={t.address} hint={t.addressHint}>
        <TextInput
          id="hotel-address"
          value={form.address}
          maxLength={HOTEL_LIMITS.addressMax}
          placeholder={t.addressPlaceholder}
          onChange={(e) => set("address", e.target.value)}
        />
      </Field>
      <div className="flex flex-col gap-2">
        <Field id="hotel-point" label={t.point} hint={t.pointHint} error={errors["point"]}>
          <TextInput
            id="hotel-point"
            value={form.point}
            placeholder={t.pointPlaceholder}
            onChange={(e) => set("point", e.target.value)}
            {...invalidProps("hotel", "point", errors)}
          />
        </Field>
        {point ? (
          <a
            href={`https://www.google.com/maps?q=${point.lat},${point.lng}`}
            target="_blank"
            rel="noreferrer"
            className="inline-flex min-h-11 items-center gap-1.5 self-start text-[15px] font-semibold text-primary hover:underline lg:min-h-0"
          >
            <ExternalLink className="h-4 w-4" aria-hidden />
            {t.pointCheck}
          </a>
        ) : null}
      </div>
    </Section>
  );
}

function RulesStep({ form, errors, set }: StepProps) {
  const time = (key: "check_in_time" | "check_out_time", label: string) => (
    <Field id={`hotel-${key}`} label={label} error={errors[key]}>
      <TextInput
        id={`hotel-${key}`}
        type="time"
        value={form[key]}
        className="min-w-0 appearance-none"
        onChange={(e) => set(key, e.target.value)}
        {...invalidProps("hotel", key, errors)}
      />
    </Field>
  );
  const check = (key: "kids_ok" | "pets_ok", label: string) => (
    <label className="flex min-h-11 cursor-pointer items-center gap-3 text-[15px] text-foreground lg:min-h-8">
      <Checkbox checked={form[key]} onCheckedChange={(on) => set(key, on === true)} />
      {label}
    </label>
  );
  const allYear = form.season_months.length === ALL_MONTHS.length;
  return (
    <Section title={t.steps.rules}>
      <div className="grid grid-cols-2 gap-5">
        {time("check_in_time", t.checkIn)}
        {time("check_out_time", t.checkOut)}
      </div>
      <div className="flex flex-col gap-1">
        {check("kids_ok", t.kids)}
        {check("pets_ok", t.pets)}
      </div>
      <Field id="hotel-rules" label={t.rules}>
        <textarea
          id="hotel-rules"
          rows={4}
          value={form.rules}
          maxLength={HOTEL_LIMITS.rulesMax}
          placeholder={t.rulesPlaceholder}
          className={textareaClass}
          onChange={(e) => set("rules", e.target.value)}
        />
      </Field>
      <div role="group" aria-label={t.season}>
        <p className="text-[15px] font-semibold text-foreground">{t.season}</p>
        <div className="mt-2.5 flex flex-wrap gap-2">
          <MonthButton
            id="hotel-season_months"
            on={allYear}
            onClick={() => set("season_months", allYear ? [] : [...ALL_MONTHS])}
          >
            {t.allYear}
          </MonthButton>
          {ALL_MONTHS.map((m, i) => {
            const on = form.season_months.includes(m);
            return (
              <MonthButton
                key={m}
                on={on}
                onClick={() =>
                  set(
                    "season_months",
                    on
                      ? form.season_months.filter((x) => x !== m)
                      : [...form.season_months, m].sort((a, b) => a - b),
                  )
                }
              >
                {MONTHS[i]!}
              </MonthButton>
            );
          })}
        </div>
        {errors["season_months"] ? (
          <p className="mt-2 text-[14px] text-destructive">{errors["season_months"]}</p>
        ) : (
          <p className="mt-2 text-[14px] text-muted-foreground">{t.seasonHint}</p>
        )}
      </div>
      <Field
        id="hotel-whatsapp"
        label={t.whatsapp}
        hint={t.whatsappHint}
        error={errors["whatsapp"]}
      >
        <TextInput
          id="hotel-whatsapp"
          type="tel"
          inputMode="tel"
          maxLength={40}
          value={form.whatsapp}
          placeholder="+996 555 123 456"
          onChange={(e) => set("whatsapp", e.target.value)}
          {...invalidProps("hotel", "whatsapp", errors)}
        />
      </Field>
    </Section>
  );
}

function MonthButton({
  id,
  on,
  onClick,
  children,
}: {
  id?: string;
  on: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      id={id}
      aria-pressed={on}
      onClick={onClick}
      className={cn(
        "inline-flex h-11 min-w-14 items-center justify-center rounded-[12px] border px-3 text-[14px] font-medium transition-colors duration-150 lg:h-10",
        on
          ? "border-primary bg-secondary font-semibold text-primary"
          : "border-border bg-card text-foreground hover:bg-secondary",
      )}
    >
      {children}
    </button>
  );
}
