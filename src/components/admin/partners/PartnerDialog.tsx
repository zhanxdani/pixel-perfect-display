import { ImagePlus, Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";
import { dialogButton, dialogField } from "@/components/admin/AdminUi";
import { FormAlert } from "@/components/auth/AuthForm";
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
import {
  LogoFileError,
  normalizeInstagram,
  normalizeTelegram,
  normalizeWebsite,
  partnerPayload,
  removePartnerLogos,
  uploadPartnerLogo,
  useSavePartner,
  type Partner,
  type PartnerPayload,
  type PartnerHighlight,
} from "@/lib/partners";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.partners;
const f = t.form;
const DESCRIPTION_MAX = 3000;

const EMPTY: PartnerPayload = {
  name: "",
  logo_url: "",
  description_ru: "",
  description_en: "",
  description_ky: "",
  website_url: "",
  instagram_url: "",
  telegram_url: "",
  slug: "",
  is_active: true,
  highlight: "none",
};

/**
 * Adding or editing a partner. Files: a logo uploaded and then not saved
 * (cancel, or replaced again) is removed; a saved replacement removes the
 * partner's previous logo (useSavePartner).
 */
export function PartnerDialog({
  value,
  onClose,
}: {
  /** "new", a partner to edit, or null when closed. */
  value: Partner | "new" | null;
  onClose: () => void;
}) {
  // Keep the last value while the dialog animates closed.
  const [last, setLast] = useState(value);
  useEffect(() => {
    if (value) setLast(value);
  }, [value]);
  const shown = value ?? last;
  const close = useRef<() => void>(onClose);

  return (
    <Dialog open={!!value} onOpenChange={(v) => !v && close.current()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-[640px] overflow-y-auto rounded-[16px]">
        {shown ? (
          <PartnerForm
            key={shown === "new" ? "new" : shown.id}
            partner={shown === "new" ? null : shown}
            onClose={onClose}
            registerClose={(fn) => {
              close.current = fn;
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

function PartnerForm({
  partner,
  onClose,
  registerClose,
}: {
  partner: Partner | null;
  onClose: () => void;
  registerClose: (fn: () => void) => void;
}) {
  const save = useSavePartner();
  const [form, setForm] = useState<PartnerPayload>(partner ? partnerPayload(partner) : EMPTY);
  const [errors, setErrors] = useState<Partial<Record<"name" | "logo", string>>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const uploaded = useRef<string[]>([]);
  const input = useRef<HTMLInputElement>(null);
  const set = <K extends keyof PartnerPayload>(key: K, v: PartnerPayload[K]) =>
    setForm((s) => ({ ...s, [key]: v }));

  // Closing without saving: the fresh uploads are not needed.
  const cancel = () => {
    if (save.isPending || uploading) return;
    void removePartnerLogos(uploaded.current);
    onClose();
  };
  useEffect(() => {
    registerClose(cancel);
  });

  const pick = async (file: File) => {
    setErrors(({ logo: _logo, ...rest }) => rest);
    setUploading(true);
    try {
      const url = await uploadPartnerLogo(file);
      // A logo uploaded earlier in this form and replaced again is not needed.
      const unsaved = uploaded.current.filter((u) => u === form.logo_url);
      void removePartnerLogos(unsaved);
      uploaded.current = [...uploaded.current.filter((u) => u !== form.logo_url), url];
      set("logo_url", url);
    } catch (e) {
      setErrors((s) => ({
        ...s,
        logo: e instanceof LogoFileError ? e.message : staffTexts.admin.home.uploadFailed,
      }));
    } finally {
      setUploading(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const payload: PartnerPayload = {
      ...form,
      name: form.name.trim(),
      website_url: normalizeWebsite(form.website_url),
      instagram_url: normalizeInstagram(form.instagram_url),
      telegram_url: normalizeTelegram(form.telegram_url),
      slug: form.slug.trim().toLowerCase(),
    };
    setForm(payload);
    const next: typeof errors = {};
    if (!payload.name || payload.name.length > 80) next.name = f.nameRequired;
    if (!payload.logo_url) next.logo = f.logoRequired;
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    save.mutate(
      { id: partner?.id ?? null, payload, previousLogo: partner?.logo_url ?? null },
      {
        onSuccess: () => {
          void removePartnerLogos(uploaded.current.filter((u) => u !== payload.logo_url));
          uploaded.current = [];
          toast.success(partner ? t.saved : t.created);
          onClose();
        },
        onError: (err) => setFormError(errorText(err) || ru.auth.errors.generic),
      },
    );
  };

  const busy = save.isPending || uploading;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="text-[20px]">
          {partner ? f.editTitle.replace("{name}", partner.name) : f.createTitle}
        </DialogTitle>
        <DialogDescription className="text-[14px]">{t.hint}</DialogDescription>
      </DialogHeader>
      {formError ? <FormAlert>{formError}</FormAlert> : null}

      <Field id="partner-name" label={`${f.name} *`} error={errors.name}>
        <input
          id="partner-name"
          value={form.name}
          maxLength={80}
          onChange={(e) => {
            set("name", e.target.value);
            setErrors(({ name: _name, ...rest }) => rest);
          }}
          aria-invalid={!!errors.name}
          className={cn(dialogField, "h-10")}
        />
      </Field>

      <div className="flex flex-col gap-1.5">
        <span id="partner-logo-label" className="text-[14px] font-semibold text-foreground">
          {f.logo} *
        </span>
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-20 w-40 items-center justify-center overflow-hidden rounded-[12px] border border-border bg-background p-3">
            {uploading ? (
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            ) : form.logo_url ? (
              <img src={form.logo_url} alt="" className="max-h-full max-w-full object-contain" />
            ) : (
              <ImagePlus className="h-6 w-6 text-muted-foreground" />
            )}
          </span>
          <button
            type="button"
            onClick={() => input.current?.click()}
            disabled={busy}
            aria-describedby="partner-logo-hint"
            className={cn(
              dialogButton,
              "border border-border bg-card text-foreground hover:bg-secondary",
            )}
          >
            {uploading ? f.uploading : form.logo_url ? f.logoReplace : f.logoUpload}
          </button>
          <input
            ref={input}
            type="file"
            accept="image/png,image/webp,image/jpeg"
            className="sr-only"
            tabIndex={-1}
            aria-labelledby="partner-logo-label"
            data-testid="partner-logo-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void pick(file);
            }}
          />
        </div>
        <p id="partner-logo-hint" className="text-[13px] text-muted-foreground">
          {f.logoHint}
        </p>
        {errors.logo ? (
          <p role="alert" className="text-[13px] text-destructive">
            {errors.logo}
          </p>
        ) : null}
      </div>

      {(
        [
          ["description_ru", f.descriptionRu, "ru"],
          ["description_en", f.descriptionEn, "en"],
          ["description_ky", f.descriptionKy, "ky"],
        ] as const
      ).map(([key, label, lang]) => (
        <Field
          key={key}
          id={`partner-${key}`}
          label={label}
          hint={`${lang === "ru" ? "" : `${f.descriptionHint} `}${form[key].length}/${DESCRIPTION_MAX}`}
        >
          <textarea
            id={`partner-${key}`}
            lang={lang}
            rows={3}
            maxLength={DESCRIPTION_MAX}
            value={form[key]}
            onChange={(e) => set(key, e.target.value)}
            className={cn(dialogField, "resize-y")}
          />
        </Field>
      ))}

      <div className="grid gap-4 sm:grid-cols-3">
        <Field id="partner-website" label={f.website}>
          <input
            id="partner-website"
            inputMode="url"
            value={form.website_url}
            placeholder={f.websitePlaceholder}
            onChange={(e) => set("website_url", e.target.value)}
            onBlur={(e) => set("website_url", normalizeWebsite(e.target.value))}
            className={cn(dialogField, "h-10")}
          />
        </Field>
        <Field id="partner-instagram" label={f.instagram}>
          <input
            id="partner-instagram"
            value={form.instagram_url}
            placeholder={f.instagramPlaceholder}
            onChange={(e) => set("instagram_url", e.target.value)}
            onBlur={(e) => set("instagram_url", normalizeInstagram(e.target.value))}
            className={cn(dialogField, "h-10")}
          />
        </Field>
        <Field id="partner-telegram" label={f.telegram}>
          <input
            id="partner-telegram"
            value={form.telegram_url}
            placeholder={f.telegramPlaceholder}
            onChange={(e) => set("telegram_url", e.target.value)}
            onBlur={(e) => set("telegram_url", normalizeTelegram(e.target.value))}
            className={cn(dialogField, "h-10")}
          />
        </Field>
      </div>

      <Field id="partner-slug" label={f.slug} hint={f.slugHint}>
        <span className="flex items-center gap-1">
          <span className="text-[14px] text-muted-foreground">/partners/</span>
          <input
            id="partner-slug"
            value={form.slug}
            maxLength={60}
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => set("slug", e.target.value.toLowerCase())}
            className={cn(dialogField, "h-10 flex-1")}
          />
        </span>
      </Field>

      <Field id="partner-highlight" label={f.highlight} hint={f.highlightHint}>
        <select
          id="partner-highlight"
          value={form.highlight}
          onChange={(e) => set("highlight", e.target.value as PartnerHighlight)}
          className={cn(dialogField, "h-10")}
        >
          <option value="none">{f.highlightNone}</option>
          <option value="brand">{f.highlightBrand}</option>
          <option value="gold">{f.highlightGold}</option>
        </select>
      </Field>

      <label className="flex items-center justify-between gap-4 rounded-[12px] border border-border px-4 py-3">
        <span className="text-[14px] font-semibold text-foreground">{f.active}</span>
        <Switch checked={form.is_active} onCheckedChange={(v) => set("is_active", v)} />
      </label>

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
          {f.cancel}
        </button>
        <button
          type="submit"
          disabled={busy}
          className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
        >
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {partner ? f.save : f.create}
        </button>
      </DialogFooter>
    </form>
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
    <div className="flex flex-col gap-1.5">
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
