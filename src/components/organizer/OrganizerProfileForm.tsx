import { Building2, Camera, Check, ChevronDown, Copy, UserRound, X } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type ChangeEvent,
  type FormEvent,
  type ReactNode,
} from "react";
import { AvatarCropDialog } from "@/components/account/AvatarCropDialog";
import { errorText } from "@/lib/errors";
import {
  Field,
  FormAlert,
  FormCard,
  SubmitButton,
  TextInput,
  authErrorMessage,
} from "@/components/auth/AuthForm";
import { supabase } from "@/integrations/supabase/client";
import { dictionary, refName, type SiteLang } from "@/i18n";
import { dbErrorByCode } from "@/i18n/errors";
import { useCabinetLang, useCabinetT } from "@/i18n/cabinet";
import { useAuth } from "@/lib/auth";
import { useMyTelegramStatus } from "@/lib/telegram";
import {
  LOGO_BUCKET,
  logoPathFromUrl,
  removeOrganizerLogos,
  useRegions,
  useSaveOrganizerProfile,
  type OrganizerProfile,
  type OrganizerProfileInput,
} from "@/lib/organizer";
import { isPhone } from "@/lib/phone";
import {
  normalizeFacebook,
  normalizeInstagram,
  normalizeTiktok,
  normalizeWebsite,
} from "@/lib/contactLinks";
import { Switch } from "@/components/ui/switch";
import { absolute } from "@/lib/seo";
import { cn } from "@/lib/utils";

const DESCRIPTION_MAX = 1000;
const LOGO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const LOGO_MAX_BYTES = 5 * 1024 * 1024;
const TELEGRAM_RE = /^[a-zA-Z0-9_]{5,32}$/;

type OrgType = "individual" | "company";
type Errors = Partial<
  Record<
    | "display_name"
    | "region_id"
    | "description"
    | "phone"
    | "whatsapp"
    | "telegram"
    | "instagram"
    | "tiktok"
    | "facebook"
    | "website",
    string
  >
>;

/** "@name", "name", "t.me/name" or "https://t.me/name" → "@name"; null if invalid. */
function normalizeTelegram(value: string): string | null {
  const v = value
    .trim()
    .replace(/^https?:\/\//i, "")
    .replace(/^(t\.me|telegram\.me)\//i, "")
    .replace(/^@/, "");
  return TELEGRAM_RE.test(v) ? `@${v}` : null;
}

const selectClass =
  "h-12 w-full appearance-none rounded-[12px] border border-input bg-card px-4 pr-11 text-[16px] text-foreground transition-colors duration-150 focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive";

// become_organizer() raises these with a message written for the user.
const USER_FACING_HINTS = new Set([
  "already_organizer",
  "invalid_display_name",
  "invalid_region",
  "invalid_description",
  "invalid_text",
  "blocked",
  "not_authenticated",
]);

function saveErrorMessage(err: unknown, lang: SiteLang) {
  const e = (err ?? {}) as { message?: string; hint?: string };
  if (e.hint && USER_FACING_HINTS.has(e.hint) && e.message) {
    return dbErrorByCode(lang, e) || errorText(e);
  }
  return authErrorMessage(e, dictionary(lang));
}

export function OrganizerProfileForm({
  initial,
  submitLabel,
  onSaved,
}: {
  initial: OrganizerProfile | null;
  submitLabel: string;
  onSaved?: () => void;
}) {
  const lang = useCabinetLang();
  const dict = useCabinetT();
  const t = dict.cabinet.organizer.form;
  const photo = dict.cabinet.account.profile.photo;
  const { user } = useAuth();
  const regions = useRegions();
  const save = useSaveOrganizerProfile();

  const [displayName, setDisplayName] = useState(initial?.display_name ?? "");
  const [type, setType] = useState<OrgType>(initial?.type === "company" ? "company" : "individual");
  const [regionId, setRegionId] = useState(initial?.region_id ?? "");
  const [city, setCity] = useState(initial?.city ?? "");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [logoUrl, setLogoUrl] = useState<string | null>(initial?.logo_url ?? null);
  const [phone, setPhone] = useState(initial?.phone ?? "");
  const [whatsapp, setWhatsapp] = useState(initial?.whatsapp ?? "");
  const [telegram, setTelegram] = useState(initial?.telegram ?? "");
  const [whatsappPublic, setWhatsappPublic] = useState(initial?.whatsapp_public ?? false);
  const [instagram, setInstagram] = useState(initial?.instagram ? `@${initial.instagram}` : "");
  const [tiktok, setTiktok] = useState(initial?.tiktok ? `@${initial.tiktok}` : "");
  const [facebook, setFacebook] = useState(initial?.facebook ?? "");
  const [website, setWebsite] = useState(initial?.website ?? "");
  // The public Telegram contact: the linked account's @username, until the person types their own.
  const telegramStatus = useMyTelegramStatus();
  useEffect(() => {
    const username = telegramStatus.data?.telegram_username;
    if (username && !initial?.telegram) setTelegram((v) => v || `@${username}`);
  }, [telegramStatus.data?.telegram_username, initial?.telegram]);

  const [cropFile, setCropFile] = useState<File | null>(null);
  const [logoError, setLogoError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const [errors, setErrors] = useState<Errors>({});
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  if (!user) return null;

  const onPickLogo = (e: ChangeEvent<HTMLInputElement>) => {
    const picked = e.target.files?.[0];
    e.target.value = "";
    if (!picked) return;
    setLogoError(null);
    if (!LOGO_TYPES.includes(picked.type)) return setLogoError(photo.badType);
    if (picked.size > LOGO_MAX_BYTES) return setLogoError(photo.tooBig);
    setCropFile(picked);
  };

  // The file is uploaded right away; the profile row points to it on save,
  // and older files are cleaned up then.
  const uploadLogo = async (blob: Blob) => {
    const ext = blob.type === "image/webp" ? "webp" : "jpg";
    const path = `${user.id}/${Date.now()}.${ext}`;
    const { error } = await supabase.storage
      .from(LOGO_BUCKET)
      .upload(path, blob, { contentType: blob.type, cacheControl: "31536000", upsert: false });
    setCropFile(null);
    if (error) {
      setLogoError(dict.auth.errors.generic);
      return;
    }
    setLogoUrl(supabase.storage.from(LOGO_BUCKET).getPublicUrl(path).data.publicUrl);
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setNotice(null);

    const next: Errors = {};
    const name = displayName.trim();
    const desc = description.trim();
    const cleanPhone = phone.trim();
    const cleanWhatsapp = whatsapp.trim();
    const cleanTelegram = telegram.trim();
    const tg = cleanTelegram ? normalizeTelegram(cleanTelegram) : null;

    if (!name) next.display_name = t.displayNameRequired;
    if (!regionId) next.region_id = t.regionRequired;
    if (desc.length > DESCRIPTION_MAX) next.description = t.descriptionTooLong;
    if (!cleanPhone) next.phone = t.phoneRequired;
    else if (!isPhone(cleanPhone)) next.phone = dict.cabinet.account.profile.info.phoneInvalid;
    if (cleanWhatsapp && !isPhone(cleanWhatsapp))
      next.whatsapp = dict.cabinet.account.profile.info.phoneInvalid;
    if (cleanTelegram && !tg) next.telegram = t.telegramInvalid;
    if (whatsappPublic && !cleanWhatsapp) next.whatsapp = t.whatsappPublicNeedsNumber;
    const insta = normalizeInstagram(instagram);
    const tt = normalizeTiktok(tiktok);
    const fb = normalizeFacebook(facebook);
    const site = normalizeWebsite(website);
    if (insta === null) next.instagram = t.instagramInvalid;
    if (tt === null) next.tiktok = t.tiktokInvalid;
    if (fb === null) next.facebook = t.facebookInvalid;
    if (site === null) next.website = t.websiteInvalid;
    setErrors(next);
    if (Object.keys(next).length > 0) return;

    const values: OrganizerProfileInput = {
      display_name: name,
      type,
      region_id: regionId,
      city: city.trim() || null,
      description: desc || null,
      logo_url: logoUrl,
      phone: cleanPhone,
      whatsapp: cleanWhatsapp || null,
      telegram: tg,
      whatsapp_public: whatsappPublic && !!cleanWhatsapp,
      instagram: insta || null,
      tiktok: tt || null,
      facebook: fb || null,
      website: site || null,
    };

    try {
      await save.mutateAsync({ existingId: initial?.id ?? null, values });
    } catch (err) {
      setNotice({ tone: "error", text: saveErrorMessage(err, lang) });
      return;
    }
    if (tg) setTelegram(tg);
    setInstagram(insta ? `@${insta}` : "");
    setTiktok(tt ? `@${tt}` : "");
    setFacebook(fb ?? "");
    setWebsite(site ?? "");
    void removeOrganizerLogos(user.id, logoPathFromUrl(logoUrl));
    setNotice({ tone: "success", text: t.saved });
    onSaved?.();
  };

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}

      <FormCard className="flex flex-col gap-5">
        <Field id="org-name" label={t.displayName} error={errors.display_name}>
          <TextInput
            id="org-name"
            placeholder={t.displayNamePlaceholder}
            value={displayName}
            maxLength={120}
            onChange={(e) => setDisplayName(e.target.value)}
            aria-invalid={!!errors.display_name}
          />
        </Field>

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-[15px] font-semibold text-foreground">{t.type}</legend>
          <div role="radiogroup" className="grid gap-3 sm:grid-cols-2">
            <TypeCard
              selected={type === "individual"}
              onSelect={() => setType("individual")}
              icon={<UserRound className="h-5 w-5" />}
              title={t.individual.title}
              text={t.individual.text}
            />
            <TypeCard
              selected={type === "company"}
              onSelect={() => setType("company")}
              icon={<Building2 className="h-5 w-5" />}
              title={t.company.title}
              text={t.company.text}
            />
          </div>
        </fieldset>

        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="org-region" label={t.region} error={errors.region_id}>
            <div className="relative">
              <select
                id="org-region"
                value={regionId}
                onChange={(e) => setRegionId(e.target.value)}
                aria-invalid={!!errors.region_id}
                className={cn(selectClass, !regionId && "text-muted-foreground")}
              >
                <option value="" disabled>
                  {regions.isLoading ? "…" : t.regionPlaceholder}
                </option>
                {(regions.data ?? []).map((r) => (
                  <option key={r.id} value={r.id} className="text-foreground">
                    {refName(lang, r)}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground" />
            </div>
          </Field>
          <Field id="org-city" label={t.city}>
            <TextInput
              id="org-city"
              placeholder={t.cityPlaceholder}
              value={city}
              maxLength={120}
              onChange={(e) => setCity(e.target.value)}
            />
          </Field>
        </div>

        <Field id="org-description" label={t.description} error={errors.description}>
          <textarea
            id="org-description"
            rows={6}
            placeholder={t.descriptionPlaceholder}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            aria-invalid={!!errors.description}
            className="w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive"
          />
          <span
            className={cn(
              "self-end text-[13px]",
              description.trim().length > DESCRIPTION_MAX
                ? "text-destructive"
                : "text-muted-foreground",
            )}
          >
            {description.trim().length} / {DESCRIPTION_MAX}
          </span>
        </Field>

        <div className="flex flex-col gap-2">
          <span className="text-[15px] font-semibold text-foreground">{t.logo}</span>
          <div className="flex flex-wrap items-center gap-4">
            <div className="flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-[16px] border border-border bg-secondary text-primary">
              {logoUrl ? (
                <img src={logoUrl} alt="" loading="lazy" className="h-full w-full object-cover" />
              ) : (
                <Camera className="h-6 w-6" />
              )}
            </div>
            <div className="flex flex-col gap-2">
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => fileRef.current?.click()}
                  className="inline-flex h-10 items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
                >
                  <Camera className="h-4 w-4" />
                  {logoUrl ? t.logoChange : t.logoUpload}
                </button>
                {logoUrl ? (
                  <button
                    type="button"
                    onClick={() => setLogoUrl(null)}
                    className="inline-flex h-10 items-center gap-2 rounded-[12px] px-3 text-[15px] font-semibold text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
                  >
                    <X className="h-4 w-4" />
                    {t.logoRemove}
                  </button>
                ) : null}
              </div>
              <p
                className={cn(
                  "text-[14px]",
                  logoError ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {logoError ?? t.logoHint}
              </p>
            </div>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept={LOGO_TYPES.join(",")}
            onChange={onPickLogo}
            className="hidden"
          />
          <AvatarCropDialog
            file={cropFile}
            onCancel={() => setCropFile(null)}
            onConfirm={uploadLogo}
            title={t.logoCropTitle}
            shape="rounded"
          />
        </div>
      </FormCard>

      <FormCard className="flex flex-col gap-5">
        <div>
          <h2 className="h3-display text-foreground">{t.contacts}</h2>
          <p className="mt-1 text-[14px] text-muted-foreground">{t.contactsHint}</p>
        </div>
        <Field id="org-phone" label={t.phone} error={errors.phone}>
          <TextInput
            id="org-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            placeholder={dict.cabinet.account.profile.info.phonePlaceholder}
            value={phone}
            maxLength={24}
            onChange={(e) => setPhone(e.target.value)}
            aria-invalid={!!errors.phone}
          />
        </Field>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="org-whatsapp" label={t.whatsapp} error={errors.whatsapp}>
            <TextInput
              id="org-whatsapp"
              type="tel"
              inputMode="tel"
              placeholder={t.whatsappPlaceholder}
              value={whatsapp}
              maxLength={24}
              onChange={(e) => setWhatsapp(e.target.value)}
              aria-invalid={!!errors.whatsapp}
            />
          </Field>
          <Field id="org-telegram" label={t.telegram} error={errors.telegram}>
            <TextInput
              id="org-telegram"
              placeholder={t.telegramPlaceholder}
              value={telegram}
              maxLength={64}
              autoCapitalize="off"
              onChange={(e) => setTelegram(e.target.value)}
              aria-invalid={!!errors.telegram}
            />
          </Field>
        </div>
        <label
          htmlFor="org-whatsapp-public"
          className="flex cursor-pointer items-start gap-3 rounded-[12px] bg-secondary/60 p-4"
        >
          <Switch
            id="org-whatsapp-public"
            checked={whatsappPublic}
            onCheckedChange={setWhatsappPublic}
            className="mt-0.5 shrink-0"
            data-testid="org-whatsapp-public"
          />
          <span>
            <span className="block text-[15px] font-semibold text-foreground">
              {t.whatsappPublic}
            </span>
            <span className="block text-[14px] text-muted-foreground">{t.whatsappPublicHint}</span>
          </span>
        </label>
      </FormCard>

      <FormCard className="flex flex-col gap-5">
        <div>
          <h2 className="h3-display text-foreground">{t.links}</h2>
          <p className="mt-1 text-[14px] text-muted-foreground">{t.linksHint}</p>
        </div>
        {initial?.slug ? <PageLink slug={initial.slug} /> : null}
        <div className="grid gap-5 sm:grid-cols-2">
          <Field id="org-instagram" label={t.instagram} error={errors.instagram}>
            <TextInput
              id="org-instagram"
              placeholder={t.instagramPlaceholder}
              value={instagram}
              maxLength={120}
              autoCapitalize="off"
              onChange={(e) => setInstagram(e.target.value)}
              aria-invalid={!!errors.instagram}
            />
          </Field>
          <Field id="org-tiktok" label={t.tiktok} error={errors.tiktok}>
            <TextInput
              id="org-tiktok"
              placeholder={t.tiktokPlaceholder}
              value={tiktok}
              maxLength={120}
              autoCapitalize="off"
              onChange={(e) => setTiktok(e.target.value)}
              aria-invalid={!!errors.tiktok}
            />
          </Field>
          <Field id="org-facebook" label={t.facebook} error={errors.facebook}>
            <TextInput
              id="org-facebook"
              placeholder={t.facebookPlaceholder}
              value={facebook}
              maxLength={200}
              autoCapitalize="off"
              onChange={(e) => setFacebook(e.target.value)}
              aria-invalid={!!errors.facebook}
            />
          </Field>
          <Field id="org-website" label={t.website} error={errors.website}>
            <TextInput
              id="org-website"
              type="url"
              inputMode="url"
              placeholder={t.websitePlaceholder}
              value={website}
              maxLength={200}
              autoCapitalize="off"
              onChange={(e) => setWebsite(e.target.value)}
              aria-invalid={!!errors.website}
            />
          </Field>
        </div>
      </FormCard>

      <SubmitButton loading={save.isPending} className="sm:w-auto sm:self-start sm:px-8">
        {submitLabel}
      </SubmitButton>
    </form>
  );
}

function TypeCard({
  selected,
  onSelect,
  icon,
  title,
  text,
}: {
  selected: boolean;
  onSelect: () => void;
  icon: ReactNode;
  title: string;
  text: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={cn(
        "flex items-start gap-3 rounded-[12px] border bg-card p-4 text-left transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        selected ? "border-primary ring-1 ring-primary" : "border-border hover:bg-secondary/50",
      )}
    >
      <span
        className={cn(
          "flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] transition-colors duration-150",
          selected ? "bg-primary text-primary-foreground" : "bg-secondary text-primary",
        )}
      >
        {icon}
      </span>
      <span>
        <span className="block text-[16px] font-bold text-foreground">{title}</span>
        <span className="block text-[14px] text-muted-foreground">{text}</span>
      </span>
    </button>
  );
}

/** «Ваша страница на Tourricon» with a copy button: for the Instagram bio. */
function PageLink({ slug }: { slug: string }) {
  const dict = useCabinetT();
  const t = dict.cabinet.organizer.form;
  const [copied, setCopied] = useState(false);
  const url = absolute(`/organizers/${slug}`);
  const copy = () => {
    void navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  };
  return (
    <div className="rounded-[12px] border border-border p-4">
      <p className="text-[14px] font-semibold text-foreground">{t.pageLink}</p>
      <div className="mt-2 flex items-center gap-2">
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="min-w-0 truncate text-[15px] font-semibold text-primary hover:underline"
          data-testid="org-page-link"
        >
          {url.replace(/^https?:\/\//, "")}
        </a>
        <button
          type="button"
          onClick={copy}
          className="press ml-auto inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[10px] bg-secondary px-3 text-[14px] font-semibold text-primary hover:bg-secondary/80"
        >
          {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
          {copied ? t.copied : t.copyLink}
        </button>
      </div>
      <p className="mt-2 text-[13px] text-muted-foreground">{t.pageLinkHint}</p>
    </div>
  );
}
