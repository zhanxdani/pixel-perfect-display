import { Link } from "@tanstack/react-router";
import { ChevronDown, CircleCheck, Clock, Plus, Tent } from "lucide-react";
import { useCallback, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Field, FormAlert, SubmitButton, TextInput } from "@/components/auth/AuthForm";
import { HomePhotosField } from "@/components/homes/host/HomePhotosField";
import { HostHomesGate } from "@/components/homes/host/HostHomesGate";
import { panelClass, selectClass, textareaClass } from "@/components/homes/host/styles";
import ru from "@/i18n/ru";
import {
  HOME_LIMITS,
  homeErrorMessage,
  useSubmitHostApplication,
  whatsappValid,
  type HostApplication,
} from "@/lib/homes";
import { useMyOrganizer, useRegions } from "@/lib/organizer";
import { cn } from "@/lib/utils";

const t = ru.hostHomes.apply;
const f = t.form;

const dateFormat = new Intl.DateTimeFormat("ru-RU", { day: "numeric", month: "long" });

/**
 * /organizer/homes/apply — «Сдавать дом кочевника» (docs/nomad-homes.md,
 * «Заявка хозяина»): an organizer tells about the home with photos, the team
 * approves; then homes can be added. The application that waits, was
 * rejected (with the reason) or approved shows its state here.
 */
export function HostApplicationPage() {
  return (
    <div className="flex flex-col gap-6">
      <h1 className="h2-display text-foreground">{t.title}</h1>
      <HostHomesGate>
        {(state) => (
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_300px] xl:items-start">
            <div className="flex flex-col gap-5">
              <p className="max-w-2xl text-[16px] leading-relaxed text-foreground">{t.lead}</p>
              {state.is_host ? (
                <Approved />
              ) : state.application?.status === "new" ? (
                <Pending application={state.application} />
              ) : (
                <>
                  {state.application?.status === "rejected" ? (
                    <div
                      data-testid="host-application-rejected"
                      className="rounded-[14px] border border-destructive/30 bg-destructive/5 p-4 md:p-5"
                    >
                      <p className="text-[16px] font-semibold text-foreground">
                        {t.rejected.title}
                      </p>
                      {state.application.reject_reason ? (
                        <p className="mt-1 text-[15px] text-foreground">
                          {t.rejected.reason.replace("{reason}", state.application.reject_reason)}
                        </p>
                      ) : null}
                      <p className="mt-1 text-[15px] text-muted-foreground">{t.rejected.again}</p>
                    </div>
                  ) : null}
                  <ApplicationForm previous={state.application} />
                </>
              )}
            </div>
            <aside className={cn(panelClass, "md:p-6")}>
              <h2 className="text-[18px] font-bold text-foreground">{t.stepsTitle}</h2>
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
            </aside>
          </div>
        )}
      </HostHomesGate>
    </div>
  );
}

function Approved() {
  return (
    <div className={panelClass} data-testid="host-application-approved">
      <CircleCheck className="h-9 w-9 text-success" aria-hidden />
      <h2 className="mt-3 text-[24px] font-bold leading-tight text-foreground">
        {t.approved.title}
      </h2>
      <p className="mt-2 text-[16px] text-muted-foreground">{t.approved.text}</p>
      <div className="mt-5 flex flex-wrap gap-2">
        <Link
          to="/organizer/homes/new"
          className="inline-flex h-12 items-center gap-2 rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          <Plus className="h-5 w-5" aria-hidden />
          {t.approved.add}
        </Link>
        <Link
          to="/organizer/homes"
          className="inline-flex h-12 items-center gap-2 rounded-[12px] border border-border bg-card px-6 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
        >
          <Tent className="h-5 w-5 text-primary" aria-hidden />
          {t.approved.list}
        </Link>
      </div>
    </div>
  );
}

function Pending({ application }: { application: HostApplication }) {
  return (
    <div className={panelClass} data-testid="host-application-pending">
      <Clock className="h-9 w-9 text-primary" aria-hidden />
      <h2 className="mt-3 text-[24px] font-bold leading-tight text-foreground">
        {t.pending.title}
      </h2>
      <p className="mt-2 text-[16px] text-muted-foreground">
        {t.pending.text.replace("{place}", application.place)}
      </p>
      <p className="mt-3 text-[14px] text-muted-foreground">
        {t.pending.sentAt.replace("{date}", dateFormat.format(new Date(application.created_at)))}
      </p>
    </div>
  );
}

type Form = { region_id: string; place: string; about: string; whatsapp: string };
type Errors = { [K in keyof Form | "photos"]?: string | undefined };

function ApplicationForm({ previous }: { previous: HostApplication | null }) {
  const organizer = useMyOrganizer().data;
  const regions = useRegions();
  const submit = useSubmitHostApplication();
  // A rejected application fills the form again; otherwise the organizer's profile does.
  const [form, setForm] = useState<Form>(() => ({
    region_id: previous?.region_id ?? organizer?.region_id ?? "",
    place: previous?.place ?? "",
    about: previous?.about ?? "",
    whatsapp: previous?.whatsapp
      ? `+${previous.whatsapp}`
      : (organizer?.whatsapp ?? organizer?.phone ?? ""),
  }));
  // The photos of a rejected application are its own: they are not offered again.
  const [photos, setPhotos] = useState<string[]>([]);
  const [saved, setSaved] = useState<string[]>([]);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<Errors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const onBusy = useCallback((busy: boolean) => setUploading(busy), []);

  const set = (key: keyof Form) => (value: string) => {
    setForm((s) => ({ ...s, [key]: value }));
    setErrors((e) => ({ ...e, [key]: undefined }));
  };

  const validate = (): Errors => {
    const e: Errors = {};
    if (!form.region_id) e.region_id = f.required;
    const place = form.place.trim();
    if (!place) e.place = f.required;
    else if (place.length < HOME_LIMITS.applicationPlace[0]) e.place = f.shortPlace;
    const about = form.about.trim();
    if (!about) e.about = f.required;
    else if (about.length < HOME_LIMITS.applicationAbout[0]) e.about = f.shortAbout;
    if (!form.whatsapp.trim()) e.whatsapp = f.required;
    else if (!whatsappValid(form.whatsapp)) e.whatsapp = f.invalidWhatsapp;
    if (photos.length === 0) e.photos = f.photosRequired;
    return e;
  };

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    setServerError(null);
    const found = validate();
    setErrors(found);
    const first = Object.keys(found)[0];
    if (first) {
      document.getElementById(`host-${first}`)?.focus();
      return;
    }
    if (uploading) return;
    submit.mutate(
      {
        region_id: form.region_id,
        place: form.place.trim(),
        about: form.about.trim(),
        whatsapp: form.whatsapp.trim(),
        photos,
      },
      {
        onSuccess: () => {
          // The application carries the photos now: they must not be removed.
          setSaved(photos);
          toast.success(f.sent);
        },
        onError: (err) => setServerError(homeErrorMessage(err)),
      },
    );
  };

  const invalid = (key: keyof Errors) =>
    errors[key] ? { "aria-invalid": true as const, "aria-describedby": `host-${key}-error` } : {};

  return (
    <form noValidate onSubmit={onSubmit} className={cn(panelClass, "flex flex-col gap-6")}>
      <h2 className="text-[22px] font-bold leading-tight text-foreground">{f.title}</h2>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="host-region_id" label={f.region} error={errors.region_id}>
          <div className="relative">
            <select
              id="host-region_id"
              value={form.region_id}
              onChange={(e) => set("region_id")(e.target.value)}
              className={selectClass}
              {...invalid("region_id")}
            >
              <option value="">{f.regionPick}</option>
              {(regions.data ?? []).map((r) => (
                <option key={r.id} value={r.id}>
                  {r.name_ru}
                </option>
              ))}
            </select>
            <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
          </div>
        </Field>
        <Field id="host-place" label={f.place} error={errors.place}>
          <TextInput
            id="host-place"
            value={form.place}
            maxLength={HOME_LIMITS.applicationPlace[1]}
            placeholder={f.placePlaceholder}
            onChange={(e) => set("place")(e.target.value)}
            {...invalid("place")}
          />
        </Field>
      </div>

      <Field id="host-about" label={f.about} error={errors.about}>
        <textarea
          id="host-about"
          rows={5}
          value={form.about}
          maxLength={HOME_LIMITS.applicationAbout[1]}
          placeholder={f.aboutPlaceholder}
          className={textareaClass}
          onChange={(e) => set("about")(e.target.value)}
          {...invalid("about")}
        />
        <span className="self-end text-[13px] tabular-nums text-muted-foreground">
          {f.count
            .replace("{n}", String(form.about.length))
            .replace("{max}", String(HOME_LIMITS.applicationAbout[1]))}
        </span>
      </Field>

      <div className="sm:max-w-sm">
        <Field id="host-whatsapp" label={f.whatsapp} error={errors.whatsapp} hint={f.whatsappHint}>
          <TextInput
            id="host-whatsapp"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={form.whatsapp}
            maxLength={40}
            placeholder="+996 555 123 456"
            onChange={(e) => set("whatsapp")(e.target.value)}
            {...invalid("whatsapp")}
          />
        </Field>
      </div>

      <HomePhotosField
        id="host-photos"
        label={f.photos}
        hint={f.photosHint}
        error={errors.photos}
        photos={photos}
        saved={saved}
        max={HOME_LIMITS.applicationPhotos[1]}
        onBusy={onBusy}
        onChange={(next) => {
          setPhotos(next);
          setErrors((e) => ({ ...e, photos: undefined }));
        }}
      />

      {serverError ? <FormAlert>{serverError}</FormAlert> : null}

      <div className="flex flex-col gap-2">
        <SubmitButton
          loading={submit.isPending}
          disabled={uploading}
          className="h-14 rounded-full text-[17px] sm:w-auto sm:self-start sm:px-10"
        >
          {f.submit}
        </SubmitButton>
        {uploading ? <p className="text-[14px] text-muted-foreground">{f.uploadingWait}</p> : null}
      </div>
    </form>
  );
}
