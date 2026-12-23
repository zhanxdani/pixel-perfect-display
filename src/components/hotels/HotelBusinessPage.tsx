import { Link } from "@tanstack/react-router";
import {
  BedDouble,
  Building2,
  ChevronDown,
  CircleCheck,
  Clock,
  Tent,
  TentTree,
} from "lucide-react";
import { useCallback, useState, type FormEvent } from "react";
import { Field, FormAlert, SubmitButton, TextInput } from "@/components/auth/AuthForm";
import { AuthLinks, Panel } from "@/components/contests/ContestBits";
import { HotelPhotosField } from "@/components/hotels/HotelPhotosField";
import { pillClass, selectClass, textareaClass } from "@/components/hotels/styles";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { formatDate, refName, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import {
  HOTEL_KINDS,
  HOTEL_LIMITS,
  hotelErrorMessage,
  useMyHotelState,
  useSubmitHotelApplication,
  whatsappValid,
  type HotelApplication,
  type HotelApplicationPayload,
  type HotelKind,
} from "@/lib/hotelCabinet";
import { useRegions } from "@/lib/organizer";

/*
 * /hotel-business, /en/hotel-business, /ky/hotel-business — «Отельный бизнес»
 * (docs/hotels-plan.md, О3): who it suits, how it works in three steps and the
 * application. Signing in is needed — the cabinet belongs to the account — but
 * not a tour operator's profile. No documents are asked for: photos and a
 * WhatsApp number are enough. An application that waits, was refused (with the
 * reason, the form keeps what was written) or approved shows its state here.
 */

const FORM_ID = "hotel-application";
const WHO_ICONS = [Building2, BedDouble, TentTree, Tent];

export function HotelBusinessPage() {
  const lang = useLang();
  const t = useT().hotels.business;
  const { user, loading } = useAuth();
  const state = useMyHotelState();
  const host = state.data?.host ?? null;
  const application = state.data?.application ?? null;

  return (
    <>
      <section className="container-page pt-6 md:pt-10">
        <div className="rounded-[24px] border border-border bg-secondary p-6 shadow-[var(--shadow-card)] sm:p-8 md:p-12">
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground">
            <BedDouble className="h-6 w-6" aria-hidden />
          </span>
          <h1 className="h1-display mt-5 text-foreground">{t.title}</h1>
          <p className="mt-4 max-w-2xl text-[17px] leading-relaxed text-foreground md:text-[19px]">
            {t.lead}
          </p>
          <p className="mt-3 max-w-2xl text-[15px] text-muted-foreground">{t.free}</p>
        </div>
      </section>

      <section className="container-page pt-10 md:pt-14">
        <h2 className="h2-display text-foreground">{t.whoTitle}</h2>
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {t.who.map((who, i) => {
            const Icon = WHO_ICONS[i] ?? BedDouble;
            return (
              <li
                key={who.title}
                className="rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]"
              >
                <Icon className="h-6 w-6 text-primary" aria-hidden />
                <h3 className="mt-3 text-[17px] font-bold leading-snug text-foreground">
                  {who.title}
                </h3>
                <p className="mt-1.5 text-[15px] text-muted-foreground">{who.text}</p>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="container-page section-y">
        <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start">
          <div id={FORM_ID} className="min-w-0 scroll-mt-28">
            {loading || (user && state.isPending) ? (
              <LoadingBlock />
            ) : user && state.isError && !state.data ? (
              <ErrorBlock onRetry={() => void state.refetch()} />
            ) : !user ? (
              <Panel className="p-5 md:p-8">
                <div data-testid="hotel-app-guest">
                  <h2 className="text-[24px] font-bold leading-tight text-foreground">
                    {t.guest.title}
                  </h2>
                  <p className="mt-2 text-[16px] text-muted-foreground">{t.guest.text}</p>
                  <AuthLinks className="mt-5" />
                </div>
              </Panel>
            ) : host ? (
              <Panel className="p-5 md:p-8">
                <div data-testid="hotel-app-host">
                  <CircleCheck className="h-9 w-9 text-success" aria-hidden />
                  <h2 className="mt-3 text-[24px] font-bold leading-tight text-foreground">
                    {t.host.title}
                  </h2>
                  <p className="mt-2 text-[16px] text-muted-foreground">
                    {t.host.text.replace("{name}", host.name)}
                  </p>
                  <Link
                    to="/hotel-cabinet"
                    className="mt-5 inline-flex h-12 items-center justify-center rounded-full bg-primary px-6 text-[16px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
                  >
                    {t.host.open}
                  </Link>
                </div>
              </Panel>
            ) : application?.status === "new" ? (
              <Panel className="p-5 md:p-8">
                <div data-testid="hotel-app-pending">
                  <Clock className="h-9 w-9 text-primary" aria-hidden />
                  <h2 className="mt-3 text-[24px] font-bold leading-tight text-foreground">
                    {t.pending.title}
                  </h2>
                  <p className="mt-2 text-[16px] text-muted-foreground">
                    {t.pending.text.replace("{name}", application.name)}
                  </p>
                  <p className="mt-3 text-[14px] text-muted-foreground">
                    {t.pending.sentAt.replace(
                      "{date}",
                      formatDate(lang, new Date(application.created_at), {
                        day: "numeric",
                        month: "long",
                      }),
                    )}
                  </p>
                </div>
              </Panel>
            ) : (
              <>
                {application?.status === "rejected" ? (
                  <div
                    data-testid="hotel-app-rejected"
                    className="mb-5 rounded-[14px] border border-destructive/30 bg-destructive/5 p-4 md:p-5"
                  >
                    <p className="text-[16px] font-semibold text-foreground">{t.rejected.title}</p>
                    {application.reject_reason ? (
                      <p className="mt-1 break-words text-[15px] text-foreground">
                        {t.rejected.reason.replace("{reason}", application.reject_reason)}
                      </p>
                    ) : null}
                    <p className="mt-1 text-[15px] text-muted-foreground">{t.rejected.again}</p>
                  </div>
                ) : null}
                <ApplicationForm key={application?.id ?? "new"} last={application} />
              </>
            )}
          </div>

          <aside className="lg:sticky lg:top-28">
            <Panel>
              <h2 className="text-[19px] font-bold text-foreground">{t.stepsTitle}</h2>
              <ol className="mt-4 flex flex-col gap-4">
                {t.steps.map((step, i) => (
                  <li key={step} className="flex gap-3">
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary text-[14px] font-bold text-primary-foreground">
                      {i + 1}
                    </span>
                    <span className="pt-0.5 text-[15px] text-foreground">{step}</span>
                  </li>
                ))}
              </ol>
            </Panel>
          </aside>
        </div>
      </section>
    </>
  );
}

type Form = Omit<HotelApplicationPayload, "kind" | "lang"> & { kind: HotelKind | null };
type Errors = { [K in keyof Form]?: string | undefined };

/** The application; after a refusal it opens with what was sent (`last`). */
function ApplicationForm({ last }: { last: HotelApplication | null }) {
  const lang = useLang();
  const words = useT().hotels;
  const t = words.business.form;
  const regions = useRegions();
  const submit = useSubmitHotelApplication();
  const [form, setForm] = useState<Form>(() => ({
    name: last?.name ?? "",
    kind: last?.kind ?? null,
    region_id: last?.region_id ?? "",
    place: last?.place ?? "",
    about: last?.about ?? "",
    whatsapp: last?.whatsapp ? `+${last.whatsapp}` : "",
    photos: last?.photos ?? [],
  }));
  /** The photos an application already carries: never deleted from here. */
  const [saved, setSaved] = useState<readonly string[]>(last?.photos ?? []);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const onBusy = useCallback((busy: boolean) => setUploading(busy), []);

  const set = <K extends keyof Form>(key: K, value: Form[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const validate = (): Errors => {
    const e: Errors = {};
    if (form.name.trim().length < HOTEL_LIMITS.nameMin) e.name = t.errors.name;
    if (!form.kind) e.kind = t.errors.kind;
    if (!form.region_id) e.region_id = t.errors.region_id;
    if (form.place.trim().length < HOTEL_LIMITS.placeMin) e.place = t.errors.place;
    if (form.about.trim().length < HOTEL_LIMITS.aboutMin) e.about = t.errors.about;
    if (!whatsappValid(form.whatsapp)) e.whatsapp = t.errors.whatsapp;
    if (!form.photos.length) e.photos = t.errors.photos;
    return e;
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setServerError(null);
    if (uploading) return;
    const found = validate();
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first || !form.kind) {
      document.getElementById(`hotel-app-${first}`)?.focus();
      return;
    }
    submit.mutate(
      {
        name: form.name.trim(),
        kind: form.kind,
        region_id: form.region_id,
        place: form.place.trim(),
        about: form.about.trim(),
        whatsapp: form.whatsapp.trim(),
        photos: form.photos,
        lang,
      },
      {
        onSuccess: () => {
          // The application carries the photos now: they must not be removed.
          setSaved(form.photos);
          document.getElementById(FORM_ID)?.scrollIntoView({ block: "start" });
        },
        onError: (e) => setServerError(hotelErrorMessage(e, lang)),
      },
    );
  };

  const invalid = (key: keyof Form) =>
    errors[key]
      ? { "aria-invalid": true as const, "aria-describedby": `hotel-app-${key}-error` }
      : {};

  return (
    <Panel className="p-5 md:p-8">
      <h2 className="text-[24px] font-bold leading-tight text-foreground md:text-[28px]">
        {t.title}
      </h2>
      <form
        noValidate
        onSubmit={onSubmit}
        className="mt-6 flex flex-col gap-6"
        data-testid="hotel-app-form"
      >
        <Field id="hotel-app-name" label={t.name} hint={t.nameHint} error={errors.name}>
          <TextInput
            id="hotel-app-name"
            value={form.name}
            maxLength={HOTEL_LIMITS.nameMax}
            autoComplete="organization"
            placeholder={t.namePlaceholder}
            onChange={(e) => set("name", e.target.value)}
            {...invalid("name")}
          />
        </Field>

        <fieldset>
          <legend className="text-[15px] font-semibold text-foreground">{t.kind}</legend>
          <div className="mt-3 flex flex-wrap gap-2">
            {HOTEL_KINDS.map((kind, i) => (
              <label key={kind} className="relative cursor-pointer">
                <input
                  type="radio"
                  // The first one takes the focus when nothing is chosen.
                  id={i === 0 ? "hotel-app-kind" : undefined}
                  name="hotel-app-kind"
                  value={kind}
                  checked={form.kind === kind}
                  onChange={() => set("kind", kind)}
                  className="peer sr-only"
                  {...invalid("kind")}
                />
                <span className={pillClass}>{words.kinds[kind]}</span>
              </label>
            ))}
          </div>
          {errors.kind ? (
            <p id="hotel-app-kind-error" className="mt-2 text-[14px] text-destructive">
              {errors.kind}
            </p>
          ) : null}
        </fieldset>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="hotel-app-region_id" label={t.region} error={errors.region_id}>
            <span className="relative block">
              <select
                id="hotel-app-region_id"
                value={form.region_id}
                onChange={(e) => set("region_id", e.target.value)}
                className={selectClass}
                {...invalid("region_id")}
              >
                <option value="">{t.regionPick}</option>
                {(regions.data ?? []).map((r) => (
                  <option key={r.id} value={r.id}>
                    {refName(lang, r)}
                  </option>
                ))}
              </select>
              <ChevronDown
                className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground"
                aria-hidden
              />
            </span>
          </Field>
          <Field id="hotel-app-place" label={t.place} hint={t.placeHint} error={errors.place}>
            <TextInput
              id="hotel-app-place"
              value={form.place}
              maxLength={HOTEL_LIMITS.placeMax}
              placeholder={t.placePlaceholder}
              onChange={(e) => set("place", e.target.value)}
              {...invalid("place")}
            />
          </Field>
        </div>

        <Field id="hotel-app-about" label={t.about} error={errors.about}>
          <textarea
            id="hotel-app-about"
            rows={5}
            value={form.about}
            maxLength={HOTEL_LIMITS.aboutMax}
            placeholder={t.aboutPlaceholder}
            className={textareaClass}
            onChange={(e) => set("about", e.target.value)}
            {...invalid("about")}
          />
          <span className="self-end text-[13px] tabular-nums text-muted-foreground">
            {t.count
              .replace("{n}", String(form.about.length))
              .replace("{max}", String(HOTEL_LIMITS.aboutMax))}
          </span>
        </Field>

        <Field
          id="hotel-app-whatsapp"
          label={t.whatsapp}
          hint={t.whatsappHint}
          error={errors.whatsapp}
        >
          <TextInput
            id="hotel-app-whatsapp"
            type="tel"
            inputMode="tel"
            value={form.whatsapp}
            maxLength={40}
            autoComplete="tel"
            placeholder="+996 555 123 456"
            onChange={(e) => set("whatsapp", e.target.value)}
            {...invalid("whatsapp")}
          />
        </Field>

        <HotelPhotosField
          id="hotel-app-photos"
          label={t.photos}
          hint={t.photosHint}
          error={errors.photos}
          photos={form.photos}
          saved={saved}
          max={HOTEL_LIMITS.applicationPhotos}
          onBusy={onBusy}
          onChange={(next) => set("photos", next)}
        />

        {serverError ? <FormAlert>{serverError}</FormAlert> : null}
        <SubmitButton loading={submit.isPending} disabled={uploading} className="sm:w-auto sm:px-8">
          {t.submit}
        </SubmitButton>
      </form>
    </Panel>
  );
}
