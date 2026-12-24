import { Check, Copy, ExternalLink, ImagePlus, Trash2 } from "lucide-react";
import { useRef, useState, type ChangeEvent, type FormEvent } from "react";
import siteImage from "@/assets/hero-kyrgyzstan.jpg";
import { AdminPageHeader } from "@/components/admin/AdminUi";
import { FormAlert, SubmitButton } from "@/components/auth/AuthForm";
import { type SiteLang, useDictionary } from "@/i18n";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import { MediaFileError } from "@/lib/livingHome";
import { PRODUCTION_ORIGIN } from "@/lib/site";
import {
  freshShareLink,
  makeShareImage,
  SHARE_DESCRIPTION_MAX,
  SHARE_IMAGE_TYPES,
  SHARE_TITLE_MAX,
  toDraft,
  uploadShareImage,
  useSaveSharePreview,
  type SharePreviewDraft,
  type SharePreviewRow,
} from "@/lib/sharePreview";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.share;

const LANGS: { lang: SiteLang; label: string }[] = [
  { lang: "ru", label: "Русский" },
  { lang: "en", label: "English" },
  { lang: "ky", label: "Кыргызча" },
];

const inputClass =
  "w-full rounded-[10px] border border-input bg-card px-3 text-[14px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";

/**
 * The home page's link preview (docs/share-preview.md): the picture, title
 * and description messengers show for tourricon.com, in three languages,
 * with a card that looks like the one in a chat.
 */
export function SharePreviewEditor({ data }: { data: SharePreviewRow | null }) {
  const save = useSaveSharePreview();
  const [saved, setSaved] = useState(data);
  const [draft, setDraft] = useState<SharePreviewDraft>(() => toDraft(data));
  const [lang, setLang] = useState<SiteLang>("ru");
  const [upload, setUpload] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const set = (key: keyof SharePreviewDraft, value: string) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setNotice(null);
  };

  const onFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setNotice(null);
    setUpload(0);
    try {
      const blob = await makeShareImage(file);
      const url = await uploadShareImage(blob, setUpload);
      set("image_url", url);
    } catch (err) {
      setNotice({
        tone: "error",
        text: err instanceof MediaFileError ? err.message : t.uploadFailed,
      });
    } finally {
      setUpload(null);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate(draft, {
      onSuccess: (row) => {
        setSaved(row);
        setNotice({ tone: "success", text: t.saved });
      },
      onError: (err) =>
        setNotice({ tone: "error", text: errorText(err) || ru.auth.errors.generic }),
    });
  };

  const link = freshShareLink(PRODUCTION_ORIGIN, saved);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      /* the link stays selectable */
    }
  };

  const fallback = useDictionary(lang).seo.pages.home;
  const previewTitle = draft[`title_${lang}`].trim() || fallback.title;
  const previewDescription = draft[`description_${lang}`].trim() || fallback.description;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <AdminPageHeader title={t.title}>
        <a
          href="/"
          target="_blank"
          rel="noreferrer"
          className="inline-flex min-h-10 items-center gap-1.5 text-[14px] font-semibold text-primary hover:underline"
        >
          {t.openSite}
          <ExternalLink className="h-4 w-4" />
        </a>
      </AdminPageHeader>

      <p className="text-[14px] text-muted-foreground">{t.intro}</p>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="flex flex-col gap-6">
          {/* The picture */}
          <section className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] md:p-5">
            <div>
              <h2 className="text-[18px] font-bold text-foreground">{t.image}</h2>
              <p className="mt-1 text-[14px] text-muted-foreground">{t.imageHint}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                disabled={upload !== null}
                className="inline-flex min-h-10 items-center gap-2 rounded-[10px] bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:opacity-90 disabled:opacity-60"
              >
                <ImagePlus className="h-4 w-4" />
                {upload !== null ? t.uploading.replace("{percent}", String(upload)) : t.upload}
              </button>
              {draft.image_url ? (
                <button
                  type="button"
                  onClick={() => set("image_url", "")}
                  className="inline-flex min-h-10 items-center gap-2 rounded-[10px] border border-border px-4 text-[14px] font-semibold text-foreground hover:bg-secondary"
                >
                  <Trash2 className="h-4 w-4" />
                  {t.useSiteImage}
                </button>
              ) : null}
              <input
                ref={fileRef}
                type="file"
                accept={SHARE_IMAGE_TYPES.join(",")}
                className="hidden"
                onChange={(e) => void onFile(e)}
                data-testid="share-image-input"
              />
            </div>
          </section>

          {/* The texts */}
          <section className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] md:p-5">
            <div>
              <h2 className="text-[18px] font-bold text-foreground">{t.texts}</h2>
              <p className="mt-1 text-[14px] text-muted-foreground">{t.textsHint}</p>
            </div>
            <div role="tablist" aria-label={t.language} className="flex flex-wrap gap-2">
              {LANGS.map((l) => (
                <button
                  key={l.lang}
                  type="button"
                  role="tab"
                  aria-selected={lang === l.lang}
                  onClick={() => setLang(l.lang)}
                  className={cn(
                    "min-h-9 rounded-full border px-4 text-[13px] font-semibold",
                    lang === l.lang
                      ? "border-primary bg-primary text-primary-foreground"
                      : "border-border text-foreground hover:bg-secondary",
                  )}
                >
                  {l.label}
                </button>
              ))}
            </div>
            <Field
              id={`share-title-${lang}`}
              label={t.titleLabel}
              value={draft[`title_${lang}`]}
              placeholder={fallback.title}
              maxLength={SHARE_TITLE_MAX}
              onChange={(v) => set(`title_${lang}`, v)}
            />
            <Field
              id={`share-description-${lang}`}
              label={t.descriptionLabel}
              value={draft[`description_${lang}`]}
              placeholder={fallback.description}
              maxLength={SHARE_DESCRIPTION_MAX}
              multiline
              onChange={(v) => set(`description_${lang}`, v)}
            />
            <Field
              id={`share-alt-${lang}`}
              label={t.altLabel}
              value={draft[`image_alt_${lang}`]}
              placeholder={t.altPlaceholder}
              maxLength={SHARE_DESCRIPTION_MAX}
              onChange={(v) => set(`image_alt_${lang}`, v)}
            />
          </section>

          <div className="flex flex-col gap-3">
            {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
            <SubmitButton
              loading={save.isPending}
              disabled={save.isPending || upload !== null}
              className="sm:w-auto sm:self-start sm:px-8"
            >
              {t.save}
            </SubmitButton>
          </div>
        </div>

        {/* What a chat shows */}
        <aside className="flex flex-col gap-4">
          <div>
            <h2 className="text-[16px] font-bold text-foreground">{t.preview}</h2>
            <p className="mt-1 text-[13px] text-muted-foreground">{t.previewHint}</p>
          </div>
          <div
            className="overflow-hidden rounded-[18px] bg-[#26272b] text-white shadow-[var(--shadow-card)]"
            data-testid="share-preview-card"
          >
            <img
              src={draft.image_url || siteImage}
              alt=""
              className="aspect-[1200/630] w-full object-cover"
            />
            <div className="flex flex-col gap-1 px-4 py-3">
              <p className="line-clamp-2 text-[15px] font-bold leading-snug">{previewTitle}</p>
              <p className="line-clamp-2 text-[13px] leading-snug text-white/70">
                {previewDescription}
              </p>
              <p className="mt-1 text-[12px] text-white/60">tourricon.com</p>
            </div>
          </div>

          <div className="flex flex-col gap-3 rounded-[16px] border border-border bg-secondary p-4 text-[13px] text-foreground">
            <h3 className="text-[15px] font-bold">{t.cacheTitle}</h3>
            <p>{t.cacheIntro}</p>
            <div className="flex flex-col gap-1.5">
              <span className="font-semibold">{t.freshLink}</span>
              <div className="flex items-center gap-2">
                <code
                  className="min-w-0 flex-1 truncate rounded-[8px] bg-card px-2 py-1.5"
                  data-testid="share-fresh-link"
                >
                  {link}
                </code>
                <button
                  type="button"
                  onClick={() => void copy()}
                  aria-label={t.copy}
                  className="inline-flex h-11 lg:h-8 w-11 lg:w-8 shrink-0 items-center justify-center rounded-[8px] border border-border bg-card hover:bg-background"
                >
                  {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                </button>
              </div>
              <span className="text-muted-foreground">{t.freshLinkHint}</span>
            </div>
            <ul className="flex list-disc flex-col gap-1.5 pl-5">
              <li>
                {t.cacheMeta}{" "}
                <a
                  href={`https://developers.facebook.com/tools/debug/?q=${encodeURIComponent(`${PRODUCTION_ORIGIN}/`)}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-primary hover:underline"
                >
                  Sharing Debugger
                </a>
                {t.cacheMetaAfter}
              </li>
              <li>
                {t.cacheTelegram}{" "}
                <a
                  href="https://t.me/WebpageBot"
                  target="_blank"
                  rel="noreferrer"
                  className="font-semibold text-primary hover:underline"
                >
                  @WebpageBot
                </a>
                {t.cacheTelegramAfter}
              </li>
              <li>{t.cacheWhatsapp}</li>
            </ul>
          </div>
        </aside>
      </div>
    </form>
  );
}

function Field({
  id,
  label,
  value,
  onChange,
  multiline,
  maxLength,
  placeholder,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (v: string) => void;
  multiline?: boolean;
  maxLength: number;
  placeholder?: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex items-baseline justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-semibold text-foreground">
          {label}
        </label>
        <span className="text-[12px] text-muted-foreground">
          {value.length}/{maxLength}
        </span>
      </div>
      {multiline ? (
        <textarea
          id={id}
          value={value}
          rows={3}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={cn(inputClass, "py-2")}
        />
      ) : (
        <input
          id={id}
          value={value}
          maxLength={maxLength}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          className={cn(inputClass, "h-10")}
        />
      )}
    </div>
  );
}
