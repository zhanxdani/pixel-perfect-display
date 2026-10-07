import { Link } from "@tanstack/react-router";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  ImagePlus,
  Loader2,
  Plus,
  RotateCcw,
  Trash2,
} from "lucide-react";
import { useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { AdminPageHeader } from "@/components/admin/AdminUi";
import { FormAlert, SubmitButton } from "@/components/auth/AuthForm";
import en from "@/i18n/en";
import ru from "@/i18n/ru";
import { errorText } from "@/lib/errors";
import {
  defaultHeroDraft,
  emptySlide,
  MAX_HERO_SLIDES,
  uploadHeroPhoto,
  useSaveHomeHero,
  type AdminHero,
  type HeroDraft,
  type HeroSlideDraft,
} from "@/lib/hero";
import { getImageUrl } from "@/lib/images";
import { useCategories } from "@/lib/tours";
import { cn } from "@/lib/utils";

const t = ru.admin.hero;
const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp"];
const PHOTO_MAX_BYTES = 10 * 1024 * 1024;

const inputClass =
  "h-10 w-full rounded-[10px] border border-input bg-card px-3 text-[14px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";
const buttonClass =
  "inline-flex h-10 items-center justify-center gap-2 rounded-[10px] px-3 text-[14px] font-semibold transition-colors duration-150 disabled:opacity-50";

/** The admin's form for the home hero: titles, timing and up to 5 slides. */
export function HeroEditor({ data }: { data: AdminHero }) {
  const save = useSaveHomeHero();
  const [draft, setDraft] = useState<HeroDraft>(data.draft);
  const [saved, setSaved] = useState(data.saved);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [uploading, setUploading] = useState(0);

  const set = <K extends keyof HeroDraft>(key: K, value: HeroDraft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setNotice(null);
  };
  const setSlide = (uid: string, patch: Partial<HeroSlideDraft>) =>
    set(
      "slides",
      draft.slides.map((s) => (s.uid === uid ? { ...s, ...patch } : s)),
    );
  const move = (i: number, by: -1 | 1) => {
    const slides = [...draft.slides];
    const [s] = slides.splice(i, 1);
    slides.splice(i + by, 0, s!);
    set("slides", slides);
  };

  const validate = (): string | null => {
    const sec = Number(draft.autoplay_seconds);
    if (!Number.isInteger(sec) || sec < 3 || sec > 30) return t.errors.autoplay;
    if (draft.slides.length === 0) return t.errors.noSlides;
    if (!draft.slides.some((s) => s.is_active)) return t.errors.noActive;
    for (const [i, s] of draft.slides.entries()) {
      const n = String(i + 1);
      if (!s.image_url.trim()) return t.errors.photo.replace("{n}", n);
      if (!s.label_ru.trim()) return t.errors.label.replace("{n}", n);
      if (s.link_max_hours.trim() && !/^\d+$/.test(s.link_max_hours.trim()))
        return t.errors.hours.replace("{n}", n);
    }
    return null;
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const error = validate();
    if (error) {
      setNotice({ tone: "error", text: error });
      return;
    }
    save.mutate(draft, {
      onSuccess: () => {
        setSaved(true);
        setNotice({ tone: "success", text: t.saved });
      },
      onError: (err) =>
        setNotice({ tone: "error", text: errorText(err) || ru.auth.errors.generic }),
    });
  };

  const full = draft.slides.length >= MAX_HERO_SLIDES;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6">
      <AdminPageHeader title={t.title}>
        <Link
          to="/"
          target="_blank"
          className="inline-flex min-h-10 items-center gap-1.5 text-[14px] font-semibold text-primary hover:underline"
        >
          {t.openSite}
          <ExternalLink className="h-4 w-4" />
        </Link>
      </AdminPageHeader>

      {!saved ? (
        <p className="rounded-[12px] border border-border bg-secondary px-4 py-3 text-[14px] text-foreground">
          {t.defaultNote}
        </p>
      ) : null}

      <Card title={t.texts} hint={t.textsHint}>
        <div className="grid gap-4 md:grid-cols-2">
          <Input
            id="hero-title-ru"
            label={t.titleRu}
            value={draft.title_ru}
            placeholder={ru.home.title}
            maxLength={120}
            onChange={(v) => set("title_ru", v)}
          />
          <Input
            id="hero-title-en"
            label={t.titleEn}
            value={draft.title_en}
            placeholder={en.home.title}
            maxLength={120}
            onChange={(v) => set("title_en", v)}
          />
          <Input
            id="hero-subtitle-ru"
            label={t.subtitleRu}
            value={draft.subtitle_ru}
            placeholder={ru.home.subtitle}
            maxLength={300}
            onChange={(v) => set("subtitle_ru", v)}
          />
          <Input
            id="hero-subtitle-en"
            label={t.subtitleEn}
            value={draft.subtitle_en}
            placeholder={en.home.subtitle}
            maxLength={300}
            onChange={(v) => set("subtitle_en", v)}
          />
        </div>
        <div className="max-w-xs">
          <Input
            id="hero-autoplay"
            label={t.autoplay}
            hint={t.autoplayHint}
            value={draft.autoplay_seconds}
            inputMode="numeric"
            onChange={(v) => set("autoplay_seconds", v.replace(/\D/g, "").slice(0, 2))}
          />
        </div>
      </Card>

      <section className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 className="flex items-baseline gap-2 text-[18px] font-bold text-foreground">
              {t.slides}
              <span className="text-[14px] font-semibold text-muted-foreground">
                {t.slidesCount
                  .replace("{n}", String(draft.slides.length))
                  .replace("{max}", String(MAX_HERO_SLIDES))}
              </span>
            </h2>
            <p className="mt-1 max-w-2xl text-[14px] text-muted-foreground">{t.slidesHint}</p>
          </div>
          <button
            type="button"
            onClick={() => {
              set("slides", defaultHeroDraft().slides);
              setNotice({ tone: "success", text: t.resetNote });
            }}
            className={cn(
              buttonClass,
              "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            <RotateCcw className="h-4 w-4" />
            {t.reset}
          </button>
        </div>

        {draft.slides.map((s, i) => (
          <SlideCard
            key={s.uid}
            slide={s}
            index={i}
            count={draft.slides.length}
            onChange={(patch) => setSlide(s.uid, patch)}
            onMove={(by) => move(i, by)}
            onRemove={() =>
              set(
                "slides",
                draft.slides.filter((x) => x.uid !== s.uid),
              )
            }
            onUploading={(on) => setUploading((n) => n + (on ? 1 : -1))}
          />
        ))}

        <button
          type="button"
          onClick={() => set("slides", [...draft.slides, emptySlide()])}
          disabled={full}
          className={cn(
            buttonClass,
            "h-12 border border-dashed border-border bg-card text-primary hover:bg-secondary",
          )}
        >
          <Plus className="h-4 w-4" />
          {t.add}
        </button>
      </section>

      <div className="sticky bottom-0 z-10 -mx-4 flex flex-col gap-3 border-t border-border bg-background/95 px-4 py-4 backdrop-blur md:mx-0 md:rounded-[16px] md:border md:bg-card md:px-6">
        {notice ? <FormAlert tone={notice.tone}>{notice.text}</FormAlert> : null}
        <SubmitButton
          loading={save.isPending}
          disabled={save.isPending || uploading > 0}
          className="sm:w-auto sm:self-start sm:px-8"
        >
          {t.save}
        </SubmitButton>
      </div>
    </form>
  );
}

function SlideCard({
  slide: s,
  index,
  count,
  onChange,
  onMove,
  onRemove,
  onUploading,
}: {
  slide: HeroSlideDraft;
  index: number;
  count: number;
  onChange: (patch: Partial<HeroSlideDraft>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
  onUploading: (on: boolean) => void;
}) {
  const categories = useCategories();
  const fileRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [photoError, setPhotoError] = useState<string | null>(null);
  const id = (field: string) => `hero-${s.uid}-${field}`;
  const title = t.slide.replace("{n}", String(index + 1));

  const onPick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setPhotoError(null);
    if (!PHOTO_TYPES.includes(file.type)) return setPhotoError(t.badType);
    if (file.size > PHOTO_MAX_BYTES) return setPhotoError(t.tooBig);
    setBusy(true);
    onUploading(true);
    try {
      onChange({ image_url: await uploadHeroPhoto(file) });
    } catch {
      setPhotoError(t.uploadFailed);
    } finally {
      setBusy(false);
      onUploading(false);
    }
  };

  return (
    <fieldset
      aria-label={title}
      className={cn(
        "rounded-[16px] border bg-card p-4 shadow-[var(--shadow-card)] md:p-5",
        s.is_active ? "border-border" : "border-dashed border-border opacity-80",
      )}
    >
      <div className="flex flex-wrap items-center gap-2">
        <legend className="text-[16px] font-bold text-foreground">{title}</legend>
        <label className="ml-2 inline-flex cursor-pointer items-center gap-2 text-[14px] font-medium text-foreground">
          <input
            type="checkbox"
            checked={s.is_active}
            onChange={(e) => onChange({ is_active: e.target.checked })}
            className="h-4 w-4 accent-primary"
          />
          {t.active}
        </label>
        <div className="ml-auto flex items-center gap-1">
          <IconButton label={t.moveUp} disabled={index === 0} onClick={() => onMove(-1)}>
            <ArrowUp className="h-4 w-4" />
          </IconButton>
          <IconButton label={t.moveDown} disabled={index === count - 1} onClick={() => onMove(1)}>
            <ArrowDown className="h-4 w-4" />
          </IconButton>
          <IconButton label={t.remove} danger onClick={onRemove}>
            <Trash2 className="h-4 w-4" />
          </IconButton>
        </div>
      </div>

      <div className="mt-4 grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="flex flex-col gap-2">
          <span className="text-[14px] font-semibold text-foreground">{t.photo}</span>
          <div className="relative aspect-[16/10] overflow-hidden rounded-[12px] bg-muted">
            {s.image_url ? (
              <img
                src={getImageUrl(s.image_url, { width: 800 })}
                alt={s.image_alt_ru}
                className="h-full w-full object-cover"
              />
            ) : (
              <span className="flex h-full items-center justify-center text-[14px] text-muted-foreground">
                {t.noPhoto}
              </span>
            )}
            {busy ? (
              <span className="absolute inset-0 flex items-center justify-center gap-2 bg-background/70 text-[14px] font-semibold text-foreground">
                <Loader2 className="h-4 w-4 animate-spin" />
                {t.uploading}
              </span>
            ) : null}
          </div>
          <input
            ref={fileRef}
            type="file"
            accept={PHOTO_TYPES.join(",")}
            onChange={(e) => void onPick(e)}
            className="sr-only"
            id={id("file")}
            aria-label={`${title}: ${s.image_url ? t.replace : t.upload}`}
          />
          <button
            type="button"
            onClick={() => fileRef.current?.click()}
            disabled={busy}
            className={cn(
              buttonClass,
              "border border-border bg-card text-primary hover:bg-secondary",
            )}
          >
            <ImagePlus className="h-4 w-4" />
            {s.image_url ? t.replace : t.upload}
          </button>
          {photoError ? (
            <p role="alert" className="text-[13px] text-destructive">
              {photoError}
            </p>
          ) : (
            <p className="text-[13px] text-muted-foreground">{t.photoHint}</p>
          )}
          <Input
            id={id("url")}
            label={t.photoUrl}
            value={s.image_url}
            maxLength={1000}
            onChange={(v) => onChange({ image_url: v.trim() })}
          />
        </div>

        <div className="flex flex-col gap-5">
          <Group title={t.button}>
            <Input
              id={id("label-ru")}
              label={t.labelRu}
              value={s.label_ru}
              maxLength={40}
              onChange={(v) => onChange({ label_ru: v })}
            />
            <Input
              id={id("label-en")}
              label={t.labelEn}
              value={s.label_en}
              maxLength={40}
              onChange={(v) => onChange({ label_en: v })}
            />
            <Input
              id={id("sub-ru")}
              label={t.subtitleSlideRu}
              value={s.subtitle_ru}
              maxLength={60}
              onChange={(v) => onChange({ subtitle_ru: v })}
            />
            <Input
              id={id("sub-en")}
              label={t.subtitleSlideEn}
              value={s.subtitle_en}
              maxLength={60}
              onChange={(v) => onChange({ subtitle_en: v })}
            />
          </Group>

          <Group title={t.link} hint={t.linkHint} columns={3}>
            <label className="flex flex-col gap-1.5" htmlFor={id("category")}>
              <span className="text-[13px] font-semibold text-foreground">{t.category}</span>
              <select
                id={id("category")}
                value={s.link_category_id}
                onChange={(e) => onChange({ link_category_id: e.target.value })}
                className={inputClass}
              >
                <option value="">{t.anyCategory}</option>
                {(categories.data ?? []).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name_ru}
                  </option>
                ))}
                {s.link_category_id &&
                categories.data &&
                !categories.data.some((c) => c.id === s.link_category_id) ? (
                  <option value={s.link_category_id}>{s.link_category_id}</option>
                ) : null}
              </select>
            </label>
            <Input
              id={id("hours")}
              label={t.maxHours}
              value={s.link_max_hours}
              inputMode="numeric"
              onChange={(v) => onChange({ link_max_hours: v.replace(/\D/g, "").slice(0, 4) })}
            />
            <Input
              id={id("query")}
              label={t.query}
              value={s.link_query}
              maxLength={100}
              onChange={(v) => onChange({ link_query: v })}
            />
          </Group>

          <Group title={t.place} hint={t.placeHint}>
            <Input
              id={id("place-ru")}
              label={t.placeLabelRu}
              value={s.place_label_ru}
              maxLength={120}
              onChange={(v) => onChange({ place_label_ru: v })}
            />
            <Input
              id={id("place-en")}
              label={t.placeLabelEn}
              value={s.place_label_en}
              maxLength={120}
              onChange={(v) => onChange({ place_label_en: v })}
            />
            <Input
              id={id("place-q-ru")}
              label={t.placeQueryRu}
              value={s.place_query_ru}
              maxLength={100}
              onChange={(v) => onChange({ place_query_ru: v })}
            />
            <Input
              id={id("place-q-en")}
              label={t.placeQueryEn}
              value={s.place_query_en}
              maxLength={100}
              onChange={(v) => onChange({ place_query_en: v })}
            />
          </Group>

          <Group title={t.alt} hint={t.altHint}>
            <Input
              id={id("alt-ru")}
              label={t.altRu}
              value={s.image_alt_ru}
              maxLength={200}
              onChange={(v) => onChange({ image_alt_ru: v })}
            />
            <Input
              id={id("alt-en")}
              label={t.altEn}
              value={s.image_alt_en}
              maxLength={200}
              onChange={(v) => onChange({ image_alt_en: v })}
            />
          </Group>
        </div>
      </div>
    </fieldset>
  );
}

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] md:p-5">
      <div>
        <h2 className="text-[18px] font-bold text-foreground">{title}</h2>
        {hint ? <p className="mt-1 text-[14px] text-muted-foreground">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

function Group({
  title,
  hint,
  columns = 2,
  children,
}: {
  title: string;
  hint?: string;
  columns?: 2 | 3;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-3">
      <div>
        <h3 className="text-[14px] font-bold uppercase tracking-wide text-muted-foreground">
          {title}
        </h3>
        {hint ? <p className="mt-0.5 text-[13px] text-muted-foreground">{hint}</p> : null}
      </div>
      <div className={cn("grid gap-3", columns === 3 ? "sm:grid-cols-3" : "sm:grid-cols-2")}>
        {children}
      </div>
    </div>
  );
}

function Input({
  id,
  label,
  hint,
  value,
  onChange,
  ...props
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  maxLength?: number;
  inputMode?: "numeric";
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[13px] font-semibold text-foreground">
        {label}
      </label>
      <input
        id={id}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={inputClass}
        {...props}
      />
      {hint ? <p className="text-[13px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function IconButton({
  label,
  danger,
  disabled,
  onClick,
  children,
}: {
  label: string;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        buttonClass,
        "w-10 px-0",
        danger
          ? "text-destructive hover:bg-destructive/5"
          : "text-muted-foreground hover:bg-secondary hover:text-foreground",
      )}
    >
      {children}
    </button>
  );
}
