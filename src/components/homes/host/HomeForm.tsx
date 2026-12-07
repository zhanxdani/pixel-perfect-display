import { Link, useNavigate } from "@tanstack/react-router";
import { ArrowLeft, CalendarDays, ChevronDown, Loader2 } from "lucide-react";
import { useCallback, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { Field, FormAlert, TextInput } from "@/components/auth/AuthForm";
import { HomePhotosField } from "@/components/homes/host/HomePhotosField";
import {
  panelClass,
  primaryButtonClass,
  secondaryButtonClass,
  selectClass,
  textareaClass,
} from "@/components/homes/host/styles";
import { TelegramConnectDialog } from "@/components/telegram/TelegramConnectDialog";
import { Checkbox } from "@/components/ui/checkbox";
import ru from "@/i18n/ru";
import {
  EMPTY_HOME,
  HOME_AMENITIES,
  HOME_KINDS,
  HOME_LIMITS,
  homeErrorMessage,
  homePayload,
  useHomeActions,
  useSaveHome,
  whatsappValid,
  type HomePayload,
  type HostHome,
} from "@/lib/homes";
import { useMyOrganizer, useRegions } from "@/lib/organizer";
import { telegramConnected, useMyTelegramStatus } from "@/lib/telegram";
import { useLocations } from "@/lib/tours";
import { cn } from "@/lib/utils";

const t = ru.hostHomes.form;
const e = t.errors;

const MONTHS = Array.from({ length: 12 }, (_, i) =>
  new Intl.DateTimeFormat("ru-RU", { month: "short" })
    .format(new Date(2026, i, 1))
    .replace(".", ""),
);

type Errors = { [K in keyof HomePayload]?: string | undefined };

/** The numbers as the form keeps them: what is typed, checked on saving. */
type Numbers = Record<"max_guests" | "rooms" | "price_night" | "min_nights", string>;
const NUMBER_RANGES: Record<keyof Numbers, readonly [number, number]> = {
  max_guests: HOME_LIMITS.guests,
  rooms: HOME_LIMITS.rooms,
  price_night: HOME_LIMITS.price,
  min_nights: HOME_LIMITS.minNights,
};

const numbersOf = (p: HomePayload): Numbers => ({
  max_guests: String(p.max_guests),
  rooms: String(p.rooms),
  price_night: String(p.price_night),
  min_nights: String(p.min_nights),
});

/**
 * The form of a home (docs/nomad-homes.md, «Дома»): new (`home` is null) or
 * one of the host's. «Сохранить» keeps a draft or changes the home;
 * «…и отправить на проверку» sends a draft or a rejected home to the moderator
 * (3 photos, 50 characters of the description and Telegram are needed).
 */
export function HomeForm({ home }: { home: HostHome | null }) {
  const navigate = useNavigate();
  const organizer = useMyOrganizer().data;
  const regions = useRegions();
  const locations = useLocations();
  const save = useSaveHome();
  const { submit } = useHomeActions();
  const telegram = useMyTelegramStatus();

  const initial = useMemo<HomePayload>(
    () => (home ? homePayload(home) : { ...EMPTY_HOME, region_id: organizer?.region_id ?? "" }),
    [home, organizer?.region_id],
  );
  const [form, setForm] = useState<HomePayload>(initial);
  const [numbers, setNumbers] = useState<Numbers>(() => numbersOf(initial));
  const [saved, setSaved] = useState<string[]>(home?.photos ?? []);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [formError, setFormError] = useState<string | null>(null);
  /** «…и отправить на проверку» without Telegram: the window asks first, then saves and sends. */
  const [askTelegram, setAskTelegram] = useState<HomePayload | null>(null);
  const [translations, setTranslations] = useState(
    !!(home?.title_en || home?.title_ky || home?.description_en || home?.description_ky),
  );
  const onBusy = useCallback((busy: boolean) => setUploading(busy), []);

  const canSubmit = !home || home.status === "draft" || home.status === "rejected";
  const busy = save.isPending || submit.isPending;

  const set = <K extends keyof HomePayload>(key: K, value: HomePayload[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((x) => ({ ...x, [key]: undefined }));
  };
  const setNumber = (key: keyof Numbers, value: string) => {
    setNumbers((n) => ({ ...n, [key]: value.replace(/\D/g, "").slice(0, 7) }));
    setErrors((x) => ({ ...x, [key]: undefined }));
  };

  const regionLocations = (locations.data ?? []).filter((l) => l.region_id === form.region_id);

  const validate = (andSubmit: boolean): { errors: Errors; payload: HomePayload } => {
    const x: Errors = {};
    const title = form.title.trim();
    if (!title) x.title = e.required;
    else if (title.length < HOME_LIMITS.titleMin) x.title = e.title;
    for (const key of ["title_en", "title_ky"] as const) {
      const v = form[key].trim();
      if (v && v.length < HOME_LIMITS.titleMin) x[key] = e.title;
    }
    if (!form.region_id) x.region_id = e.required;
    if (form.whatsapp.trim() && !whatsappValid(form.whatsapp)) x.whatsapp = e.whatsapp;
    const parsed = {} as Record<keyof Numbers, number>;
    for (const key of Object.keys(NUMBER_RANGES) as (keyof Numbers)[]) {
      const [min, max] = NUMBER_RANGES[key];
      const n = Number(numbers[key]);
      if (!numbers[key] || !Number.isInteger(n) || n < min || n > max) {
        x[key] =
          key === "price_night"
            ? e.price
            : e.range.replace("{min}", String(min)).replace("{max}", String(max));
      }
      parsed[key] = n;
    }
    for (const key of ["check_in_time", "check_out_time"] as const) {
      if (!/^\d{2}:\d{2}$/.test(form[key])) x[key] = e.time;
    }
    if (form.season_months.length === 0) x.season_months = e.season;
    // What the moderator needs (host_submit_home): asked before anything is saved.
    if (andSubmit && form.description.trim().length < HOME_LIMITS.descriptionToSubmit)
      x.description = ru.hostHomes.errors.homes_description_required;
    if (andSubmit && form.photos.length < HOME_LIMITS.photosToSubmit)
      x.photos = ru.hostHomes.errors.homes_photos_required;
    const trim = (s: string) => s.trim();
    return {
      errors: x,
      payload: {
        ...form,
        ...parsed,
        title,
        title_en: trim(form.title_en),
        title_ky: trim(form.title_ky),
        description: trim(form.description),
        description_en: trim(form.description_en),
        description_ky: trim(form.description_ky),
        place: trim(form.place),
        address: trim(form.address),
        whatsapp: trim(form.whatsapp),
        rules: trim(form.rules),
      },
    };
  };

  const run = (payload: HomePayload, andSubmit: boolean) =>
    save.mutate(
      { id: home?.id ?? null, payload },
      {
        onSuccess: (res) => {
          setSaved(payload.photos);
          if (!andSubmit) {
            toast.success(home ? t.saved : t.savedDraft);
            void navigate({ to: "/organizer/homes" });
            return;
          }
          submit.mutate(res.id, {
            onSuccess: () => {
              toast.success(ru.hostHomes.list.submitted);
              void navigate({ to: "/organizer/homes" });
            },
            onError: (err) => {
              if (home) {
                setFormError(homeErrorMessage(err));
                return;
              }
              // The new home is saved: its own form opens, with the reason.
              toast.error(homeErrorMessage(err));
              void navigate({ to: "/organizer/homes/$homeId/edit", params: { homeId: res.id } });
            },
          });
        },
        onError: (err) => setFormError(homeErrorMessage(err)),
      },
    );

  const onSave = (andSubmit: boolean) => (event?: FormEvent) => {
    event?.preventDefault();
    setFormError(null);
    if (uploading || busy) return;
    const { errors: found, payload } = validate(andSubmit);
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      if (first === "title_en" || first === "title_ky") setTranslations(true);
      setFormError(t.invalid);
      setTimeout(() => document.getElementById(`home-${first}`)?.focus(), 0);
      return;
    }
    if (andSubmit && telegram.data && !telegramConnected(telegram.data)) {
      setAskTelegram(payload);
      return;
    }
    run(payload, andSubmit);
  };

  const invalid = (key: keyof HomePayload) =>
    errors[key] ? { "aria-invalid": true as const, "aria-describedby": `home-${key}-error` } : {};

  return (
    <form
      noValidate
      onSubmit={onSave(false)}
      className="flex flex-col gap-5"
      data-testid="home-form"
    >
      <Link
        to="/organizer/homes"
        className="inline-flex items-center gap-1.5 self-start text-[15px] font-semibold text-primary hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {t.back}
      </Link>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="h2-display text-foreground">{home ? t.editTitle : t.newTitle}</h1>
        {home ? (
          <Link
            to="/organizer/homes/$homeId/calendar"
            params={{ homeId: home.id }}
            className={secondaryButtonClass}
          >
            <CalendarDays className="h-4 w-4 text-primary" aria-hidden />
            {ru.hostHomes.list.calendar}
          </Link>
        ) : null}
      </div>

      {home?.status === "rejected" && home.reject_reason ? (
        <p
          role="status"
          className="rounded-[12px] bg-destructive/5 px-4 py-3 text-[15px] text-destructive"
        >
          {t.rejectedNote.replace("{reason}", home.reject_reason)}
        </p>
      ) : home?.status === "pending" ? (
        <p className="rounded-[12px] bg-secondary px-4 py-3 text-[15px] text-foreground">
          {t.pendingNote}
        </p>
      ) : home?.status === "published" ? (
        <p className="rounded-[12px] bg-secondary px-4 py-3 text-[15px] text-foreground">
          {t.reviewNote}
        </p>
      ) : null}

      <Section title={t.sections.kind}>
        <div role="radiogroup" aria-label={t.sections.kind} className="flex flex-wrap gap-2">
          {HOME_KINDS.map((kind) => (
            <label key={kind} className="relative cursor-pointer">
              <input
                type="radio"
                name="home-kind"
                value={kind}
                checked={form.kind === kind}
                onChange={() => set("kind", kind)}
                className="peer sr-only"
              />
              <span className="inline-flex h-11 items-center rounded-full border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary peer-checked:border-primary peer-checked:bg-primary peer-checked:text-primary-foreground peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary">
                {ru.homes.kinds[kind]}
              </span>
            </label>
          ))}
        </div>
      </Section>

      <Section title={t.sections.about}>
        <Field id="home-title" label={t.title} error={errors.title}>
          <TextInput
            id="home-title"
            value={form.title}
            maxLength={HOME_LIMITS.titleMax}
            placeholder={t.titlePlaceholder}
            onChange={(ev) => set("title", ev.target.value)}
            {...invalid("title")}
          />
        </Field>
        <Field
          id="home-description"
          label={t.description}
          hint={t.descriptionHint}
          error={errors.description}
        >
          <textarea
            id="home-description"
            rows={7}
            value={form.description}
            maxLength={HOME_LIMITS.descriptionMax}
            placeholder={t.descriptionPlaceholder}
            className={textareaClass}
            onChange={(ev) => set("description", ev.target.value)}
            {...invalid("description")}
          />
          <span className="self-end text-[13px] tabular-nums text-muted-foreground">
            {t.count
              .replace("{n}", String(form.description.length))
              .replace("{max}", String(HOME_LIMITS.descriptionMax))}
          </span>
        </Field>
        <div className="rounded-[12px] border border-border">
          <button
            type="button"
            aria-expanded={translations}
            onClick={() => setTranslations((v) => !v)}
            className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-[15px] font-semibold text-foreground"
          >
            {t.translations}
            <ChevronDown
              className={cn("h-5 w-5 shrink-0 transition-transform", translations && "rotate-180")}
              aria-hidden
            />
          </button>
          {translations ? (
            <div className="flex flex-col gap-4 border-t border-border p-4">
              <p className="text-[14px] text-muted-foreground">{t.translationsHint}</p>
              {(
                [
                  ["title_en", "description_en", t.titleEn, t.descriptionEn],
                  ["title_ky", "description_ky", t.titleKy, t.descriptionKy],
                ] as const
              ).map(([titleKey, descriptionKey, titleLabel, descriptionLabel]) => (
                <div key={titleKey} className="flex flex-col gap-3">
                  <Field id={`home-${titleKey}`} label={titleLabel} error={errors[titleKey]}>
                    <TextInput
                      id={`home-${titleKey}`}
                      value={form[titleKey]}
                      maxLength={HOME_LIMITS.titleMax}
                      onChange={(ev) => set(titleKey, ev.target.value)}
                      {...invalid(titleKey)}
                    />
                  </Field>
                  <Field id={`home-${descriptionKey}`} label={descriptionLabel}>
                    <textarea
                      id={`home-${descriptionKey}`}
                      rows={4}
                      value={form[descriptionKey]}
                      maxLength={HOME_LIMITS.descriptionMax}
                      className={textareaClass}
                      onChange={(ev) => set(descriptionKey, ev.target.value)}
                    />
                  </Field>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      </Section>

      <Section title={t.sections.photos}>
        <HomePhotosField
          id="home-photos"
          label={t.sections.photos}
          hint={t.photosHint}
          error={errors.photos}
          photos={form.photos}
          saved={saved}
          max={HOME_LIMITS.photosMax}
          onBusy={onBusy}
          onChange={(next) => set("photos", next)}
        />
      </Section>

      <Section title={t.sections.place}>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="home-region_id" label={t.region} error={errors.region_id}>
            <SelectBox>
              <select
                id="home-region_id"
                value={form.region_id}
                onChange={(ev) => {
                  set("region_id", ev.target.value);
                  set("location_id", "");
                }}
                className={selectClass}
                {...invalid("region_id")}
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
          <Field id="home-location_id" label={t.location} hint={t.locationHint}>
            <SelectBox>
              <select
                id="home-location_id"
                value={form.location_id}
                disabled={!form.region_id || regionLocations.length === 0}
                onChange={(ev) => set("location_id", ev.target.value)}
                className={selectClass}
              >
                <option value="">{t.locationNone}</option>
                {regionLocations.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name_ru}
                  </option>
                ))}
              </select>
            </SelectBox>
          </Field>
          <Field id="home-place" label={t.place} hint={t.placeHint}>
            <TextInput
              id="home-place"
              value={form.place}
              maxLength={HOME_LIMITS.placeMax}
              placeholder={t.placePlaceholder}
              onChange={(ev) => set("place", ev.target.value)}
            />
          </Field>
          <Field id="home-address" label={t.address} hint={t.addressHint}>
            <TextInput
              id="home-address"
              value={form.address}
              maxLength={HOME_LIMITS.addressMax}
              placeholder={t.addressPlaceholder}
              onChange={(ev) => set("address", ev.target.value)}
            />
          </Field>
          <Field
            id="home-whatsapp"
            label={t.whatsapp}
            hint={t.whatsappHint}
            error={errors.whatsapp}
          >
            <TextInput
              id="home-whatsapp"
              type="tel"
              inputMode="tel"
              value={form.whatsapp}
              maxLength={40}
              placeholder="+996 555 123 456"
              onChange={(ev) => set("whatsapp", ev.target.value)}
              {...invalid("whatsapp")}
            />
          </Field>
        </div>
      </Section>

      <Section title={t.sections.price}>
        <div className="grid gap-5 sm:grid-cols-2">
          {(
            [
              ["price_night", t.price],
              ["max_guests", t.maxGuests],
              ["rooms", t.rooms],
              ["min_nights", t.minNights],
            ] as const
          ).map(([key, label]) => (
            <Field key={key} id={`home-${key}`} label={label} error={errors[key]}>
              <TextInput
                id={`home-${key}`}
                inputMode="numeric"
                value={numbers[key]}
                onChange={(ev) => setNumber(key, ev.target.value)}
                {...invalid(key)}
              />
            </Field>
          ))}
        </div>
      </Section>

      <Section title={t.sections.amenities}>
        <div className="flex flex-wrap gap-2" role="group" aria-label={t.sections.amenities}>
          {HOME_AMENITIES.map((a) => {
            const on = form.amenities.includes(a);
            return (
              <button
                key={a}
                type="button"
                aria-pressed={on}
                onClick={() =>
                  set(
                    "amenities",
                    on
                      ? form.amenities.filter((x) => x !== a)
                      : HOME_AMENITIES.filter((x) => x === a || form.amenities.includes(x)),
                  )
                }
                className={cn(
                  "inline-flex h-10 items-center rounded-full border px-4 text-[14px] font-semibold transition-colors duration-150",
                  on
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-secondary",
                )}
              >
                {ru.homes.amenities[a]}
              </button>
            );
          })}
        </div>
      </Section>

      <Section title={t.sections.rules}>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="home-check_in_time" label={t.checkIn} error={errors.check_in_time}>
            <TextInput
              id="home-check_in_time"
              type="time"
              value={form.check_in_time}
              onChange={(ev) => set("check_in_time", ev.target.value)}
              {...invalid("check_in_time")}
            />
          </Field>
          <Field id="home-check_out_time" label={t.checkOut} error={errors.check_out_time}>
            <TextInput
              id="home-check_out_time"
              type="time"
              value={form.check_out_time}
              onChange={(ev) => set("check_out_time", ev.target.value)}
              {...invalid("check_out_time")}
            />
          </Field>
        </div>
        <div className="flex flex-col gap-3">
          {(
            [
              ["kids_ok", t.kids],
              ["pets_ok", t.pets],
            ] as const
          ).map(([key, label]) => (
            <div key={key} className="flex items-center gap-3">
              <Checkbox
                id={`home-${key}`}
                checked={form[key]}
                onCheckedChange={(v) => set(key, v === true)}
                className="h-5 w-5"
              />
              <label htmlFor={`home-${key}`} className="text-[15px] text-foreground">
                {label}
              </label>
            </div>
          ))}
        </div>
        <Field id="home-rules" label={t.rules}>
          <textarea
            id="home-rules"
            rows={3}
            value={form.rules}
            maxLength={HOME_LIMITS.rulesMax}
            placeholder={t.rulesPlaceholder}
            className={textareaClass}
            onChange={(ev) => set("rules", ev.target.value)}
          />
        </Field>
      </Section>

      <Section title={t.sections.season}>
        <div className="flex flex-col gap-3">
          <span id="home-season-label" className="text-[15px] font-semibold text-foreground">
            {t.season}
          </span>
          <div
            role="group"
            aria-labelledby="home-season-label"
            className="grid grid-cols-4 gap-2 sm:grid-cols-6"
          >
            {MONTHS.map((name, i) => {
              const month = i + 1;
              const on = form.season_months.includes(month);
              return (
                <button
                  key={month}
                  type="button"
                  id={i === 0 ? "home-season_months" : undefined}
                  aria-pressed={on}
                  onClick={() =>
                    set(
                      "season_months",
                      on
                        ? form.season_months.filter((m) => m !== month)
                        : [...form.season_months, month].sort((a, b) => a - b),
                    )
                  }
                  className={cn(
                    "h-10 rounded-[10px] border text-[14px] font-semibold capitalize transition-colors duration-150",
                    on
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border bg-card text-foreground hover:bg-secondary",
                  )}
                >
                  {name}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() =>
              set(
                "season_months",
                Array.from({ length: 12 }, (_, i) => i + 1),
              )
            }
            className="self-start text-[14px] font-semibold text-primary hover:underline"
          >
            {t.seasonAll}
          </button>
          {errors.season_months ? (
            <p id="home-season_months-error" className="text-[14px] text-destructive">
              {errors.season_months}
            </p>
          ) : null}
        </div>
      </Section>

      {formError ? <FormAlert>{formError}</FormAlert> : null}

      <div
        style={{ bottom: "calc(var(--tabbar-offset, 0px) + 12px)" }}
        className="sticky z-10 flex flex-wrap gap-2 rounded-[16px] border border-border bg-card/95 p-3 shadow-[var(--shadow-card)] backdrop-blur"
      >
        <button type="submit" disabled={busy || uploading} className={primaryButtonClass}>
          {save.isPending && !submit.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : null}
          {t.save}
        </button>
        {canSubmit ? (
          <button
            type="button"
            onClick={onSave(true)}
            disabled={busy || uploading}
            className={secondaryButtonClass}
          >
            {submit.isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {t.saveSubmit}
          </button>
        ) : null}
        {uploading ? (
          <p className="w-full text-[14px] text-muted-foreground">
            {ru.hostHomes.apply.form.uploadingWait}
          </p>
        ) : null}
      </div>

      <TelegramConnectDialog
        open={!!askTelegram}
        onOpenChange={(open) => {
          if (!open) setAskTelegram(null);
        }}
        reason={ru.hostHomes.list.telegramReason}
        returnTo={home ? `/organizer/homes/${home.id}/edit` : "/organizer/homes/new"}
        onReady={() => {
          if (askTelegram) run(askTelegram, true);
        }}
      />
    </form>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={cn(panelClass, "flex flex-col gap-5")}>
      <h2 className="text-[19px] font-bold text-foreground">{title}</h2>
      {children}
    </section>
  );
}

function SelectBox({ children }: { children: ReactNode }) {
  return (
    <div className="relative">
      {children}
      <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
    </div>
  );
}
