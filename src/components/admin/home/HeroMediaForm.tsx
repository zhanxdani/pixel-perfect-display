import { Film, Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { dialogButton, rowButton, Tag } from "@/components/admin/AdminUi";
import { FileSlot } from "@/components/admin/home/FileSlot";
import { emptySlot, type SlotState } from "@/components/admin/home/slot";
import { HeroFrames } from "@/components/admin/home/HeroFrames";
import { FormAlert } from "@/components/auth/AuthForm";
import ru from "@/i18n/ru";
import { errorText } from "@/lib/errors";
import {
  captureVideoFrame,
  checkImageFile,
  checkVideoFile,
  MEDIA_LIMITS,
  MediaFileError,
  readableLink,
  removeUnusedSiteMedia,
  uploadSiteMedia,
  uploadSitePhoto,
  useSaveHeroMedia,
  type HeroMediaPayload,
} from "@/lib/livingHome";
import { cn } from "@/lib/utils";
import type { AdminHeroMedia, HeroMediaKind } from "@/types/living";

const t = ru.admin.home;

const IMAGE_ACCEPT = MEDIA_LIMITS.imageTypes.join(",");

const inputClass =
  "h-10 w-full rounded-[10px] border border-input bg-card px-3 text-[14px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20";

type SlotKey = "image" | "mobile" | "mp4" | "webm" | "poster" | "mobileMp4";
type Slots = Record<SlotKey, SlotState>;
type Texts = {
  alt_ru: string;
  alt_en: string;
  place_label_ru: string;
  place_label_en: string;
  place_href: string;
};

/** What the browser measures before uploading; the server checks it again. */
type Measured = { width?: number; duration?: number };

const checks: Record<SlotKey, (file: File) => Promise<Measured>> = {
  image: (f) => checkImageFile(f, MEDIA_LIMITS.minImageWidth),
  poster: (f) => checkImageFile(f, MEDIA_LIMITS.minImageWidth),
  mobile: (f) => checkImageFile(f, MEDIA_LIMITS.minMobileWidth),
  mp4: (f) => checkVideoFile(f, "mp4"),
  webm: (f) => checkVideoFile(f, "webm"),
  mobileMp4: (f) => checkVideoFile(f, "mp4"),
};

const fileMessage = (e: unknown) => (e instanceof MediaFileError ? e.message : t.uploadFailed);

/**
 * A new background (`initial` null: a photo or a video, `file` is what the
 * admin picked with «Загрузить фото/видео») or an edit of a saved one. Files
 * upload as soon as they are picked; the preview shows the result live.
 * Uploads that end up unused are removed on save or cancel.
 */
export function HeroMediaForm({
  initial,
  kind,
  file,
  onClose,
}: {
  initial: AdminHeroMedia | null;
  kind: HeroMediaKind;
  file: File | null;
  onClose: () => void;
}) {
  const save = useSaveHeroMedia();
  const [slots, setSlots] = useState<Slots>(() => ({
    image: emptySlot(initial?.image_url ?? null),
    mobile: emptySlot(initial?.mobile_image_url ?? null),
    mp4: emptySlot(initial?.video_mp4_url ?? null),
    webm: emptySlot(initial?.video_webm_url ?? null),
    poster: emptySlot(initial?.poster_url ?? null),
    mobileMp4: emptySlot(initial?.mobile_video_mp4_url ?? null),
  }));
  const [texts, setTexts] = useState<Texts>({
    alt_ru: initial?.alt_ru ?? "",
    alt_en: initial?.alt_en ?? "",
    place_label_ru: initial?.place_label_ru ?? "",
    place_label_en: initial?.place_label_en ?? "",
    place_href: readableLink(initial?.place_href ?? ""),
  });
  const [focal, setFocal] = useState({ x: initial?.focal_x ?? 50, y: initial?.focal_y ?? 50 });
  const [activate, setActivate] = useState(!initial);
  const [error, setError] = useState<string | null>(null);

  const uploaded = useRef<string[]>([]);
  const videoFile = useRef<File | null>(null);
  const finished = useRef(false);
  const started = useRef(false);
  const slotsRef = useRef(slots);
  slotsRef.current = slots;

  const patch = (key: SlotKey, p: Partial<SlotState>) =>
    setSlots((s) => ({ ...s, [key]: { ...s[key], ...p } }));

  const upload = async (key: SlotKey, f: File, measured?: Measured) => {
    setError(null);
    patch(key, { busy: true, progress: null, error: null });
    try {
      const m = measured ?? (await checks[key](f));
      patch(key, { progress: 0 });
      const progress = (n: number) => patch(key, { progress: n });
      // Photos go up as WebP with smaller copies for phones (uploadSitePhoto).
      const isVideo = key === "mp4" || key === "webm" || key === "mobileMp4";
      const { url, width } = isVideo
        ? { url: await uploadSiteMedia(f, "hero", progress), width: m.width }
        : await uploadSitePhoto(f, "hero", progress);
      uploaded.current.push(url);
      patch(key, {
        url,
        width: width ?? null,
        duration: m.duration ?? null,
        busy: false,
        progress: null,
      });
      return true;
    } catch (e) {
      patch(key, { busy: false, progress: null, error: fileMessage(e) });
      return false;
    }
  };

  /** «Взять кадр из видео»: a frame a second in, as the poster. */
  const takeFrame = async (source?: File) => {
    const video =
      source ??
      videoFile.current ??
      (slotsRef.current.mp4.url ? await fetchVideo(slotsRef.current.mp4.url) : null);
    if (!video) return;
    patch("poster", { busy: true, progress: null, error: null });
    try {
      const frame = await captureVideoFrame(video);
      const size = await checkImageFile(frame, 0);
      if (size.width < MEDIA_LIMITS.minImageWidth) {
        throw new MediaFileError(
          `Кадр ${size.width} px в ширину, а обложке нужно от ${MEDIA_LIMITS.minImageWidth}. Загрузите видео 1080p или обложку отдельным файлом.`,
        );
      }
      await upload("poster", frame, size);
    } catch (e) {
      patch("poster", { busy: false, progress: null, error: fileMessage(e) });
    }
  };

  const pickVideo = async (f: File) => {
    videoFile.current = null;
    if (!(await upload("mp4", f))) return;
    videoFile.current = f;
    // The poster is required: a frame of the video until the admin picks another.
    if (!slotsRef.current.poster.url) await takeFrame(f);
  };

  const pick = (key: SlotKey, f: File) => void (key === "mp4" ? pickVideo(f) : upload(key, f));

  // The file picked with «Загрузить фото / видео» (once, also under StrictMode).
  useEffect(() => {
    if (!file || started.current) return;
    started.current = true;
    pick(kind === "video" ? "mp4" : "image", file);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file]);

  // Leaving the page without saving: the uploads are not needed.
  useEffect(
    () => () => {
      if (!finished.current) void removeUnusedSiteMedia(uploaded.current);
    },
    [],
  );

  const busy = Object.values(slots).some((s) => s.busy);
  const isVideo = kind === "video";
  const final = (key: SlotKey) => {
    if (key === "image") return isVideo ? null : slots.image.url;
    if (key === "mp4" || key === "webm" || key === "poster" || key === "mobileMp4")
      return isVideo ? slots[key].url : null;
    return slots.mobile.url;
  };

  const validate = (): string | null => {
    if (busy) return t.errors.uploading;
    if (!isVideo && !slots.image.url) return t.errors.photo;
    if (isVideo && !slots.mp4.url) return t.errors.video;
    if (isVideo && !slots.poster.url) return t.errors.poster;
    if (!texts.alt_ru.trim()) return t.errors.alt;
    const href = texts.place_href.trim();
    if (href && !/^(\/(?!\/)|https:\/\/\S+$)/.test(href)) return t.errors.href;
    return null;
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const problem = validate();
    if (problem) return setError(problem);
    const payload: HeroMediaPayload = {
      ...(initial ? { id: initial.id } : {}),
      kind,
      image_url: final("image"),
      image_width: slots.image.width,
      mobile_image_url: final("mobile"),
      mobile_image_width: slots.mobile.width,
      video_mp4_url: final("mp4"),
      video_duration: slots.mp4.duration,
      video_webm_url: final("webm"),
      poster_url: final("poster"),
      poster_width: slots.poster.width,
      mobile_video_mp4_url: final("mobileMp4"),
      mobile_video_duration: slots.mobileMp4.duration,
      alt_ru: texts.alt_ru.trim(),
      alt_en: texts.alt_en.trim() || null,
      place_label_ru: texts.place_label_ru.trim() || null,
      place_label_en: texts.place_label_en.trim() || null,
      // Unchanged: the link as it was saved (it may be percent-encoded).
      place_href:
        initial?.place_href && readableLink(initial.place_href) === texts.place_href.trim()
          ? initial.place_href
          : texts.place_href.trim() || null,
      focal_x: focal.x,
      focal_y: focal.y,
    };
    const kept = new Set(
      (["image", "mobile", "mp4", "webm", "poster", "mobileMp4"] as const)
        .map(final)
        .filter(Boolean),
    );
    const before = initial
      ? [
          initial.image_url,
          initial.mobile_image_url,
          initial.video_mp4_url,
          initial.video_webm_url,
          initial.poster_url,
          initial.mobile_video_mp4_url,
        ]
      : [];
    const discard = [...uploaded.current, ...before].filter((u) => u && !kept.has(u));
    const makeActive = activate && !initial?.is_active;
    save.mutate(
      { payload, activate: makeActive, discard },
      {
        onSuccess: () => {
          finished.current = true;
          toast.success(makeActive ? t.savedActive : t.saved);
          onClose();
        },
        onError: (err) => setError(errorText(err) || ru.auth.errors.generic),
      },
    );
  };

  const cancel = () => {
    finished.current = true;
    void removeUnusedSiteMedia(uploaded.current);
    onClose();
  };

  const setText = (key: keyof Texts) => (v: string) => {
    setTexts((x) => ({ ...x, [key]: v }));
    setError(null);
  };

  const title = initial ? t.editMedia : isVideo ? t.newVideo : t.newPhoto;

  return (
    <form
      onSubmit={onSubmit}
      noValidate
      aria-label={title}
      className="flex flex-col gap-5 rounded-[16px] border border-primary/40 bg-card p-4 shadow-[var(--shadow-card)] md:p-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-[18px] font-bold text-foreground">{title}</h2>
        <Tag>{t.kinds[kind]}</Tag>
        {initial?.is_active ? <Tag tone="warning">{t.activeBadge}</Tag> : null}
      </div>

      <div className="flex flex-col gap-6">
        <HeroFrames
          media={{
            kind,
            image: isVideo ? slots.poster.url : slots.image.url,
            video: slots.mp4.url,
            mobileImage: slots.mobile.url,
            mobileVideo: isVideo ? slots.mobileMp4.url : null,
            alt: texts.alt_ru,
            place: texts.place_label_ru.trim(),
            focalX: focal.x,
            focalY: focal.y,
          }}
          onFocal={(x, y) => setFocal({ x, y })}
        />

        <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
          <fieldset className="flex flex-col gap-4">
            <legend className="mb-3 text-[14px] font-bold uppercase tracking-wide text-muted-foreground">
              {t.files}
            </legend>
            {isVideo ? (
              <>
                <FileSlot
                  name="hero-mp4"
                  label={t.video}
                  hint={t.videoHint}
                  accept="video/mp4"
                  video
                  slot={slots.mp4}
                  onPick={(f) => pick("mp4", f)}
                />
                <FileSlot
                  name="hero-poster"
                  label={t.poster}
                  hint={t.posterHint}
                  accept={IMAGE_ACCEPT}
                  slot={slots.poster}
                  onPick={(f) => pick("poster", f)}
                  extra={
                    slots.mp4.url ? (
                      <button
                        type="button"
                        disabled={slots.poster.busy || slots.mp4.busy}
                        onClick={() => void takeFrame()}
                        className={cn(rowButton, "text-primary hover:bg-secondary")}
                      >
                        <Film className="h-3.5 w-3.5" />
                        {t.takeFrame}
                      </button>
                    ) : null
                  }
                />
                <FileSlot
                  name="hero-webm"
                  label={t.webm}
                  hint={t.webmHint}
                  accept="video/webm"
                  video
                  slot={slots.webm}
                  onPick={(f) => pick("webm", f)}
                  onRemove={() => patch("webm", emptySlot())}
                />
                <FileSlot
                  name="hero-mobile-mp4"
                  label={t.mobileVideo}
                  hint={t.mobileVideoHint}
                  accept="video/mp4"
                  video
                  slot={slots.mobileMp4}
                  onPick={(f) => pick("mobileMp4", f)}
                  onRemove={() => patch("mobileMp4", emptySlot())}
                />
              </>
            ) : (
              <FileSlot
                name="hero-image"
                label={t.photo}
                hint={t.photoHint}
                accept={IMAGE_ACCEPT}
                slot={slots.image}
                onPick={(f) => pick("image", f)}
              />
            )}
            <FileSlot
              name="hero-mobile"
              label={t.mobile}
              hint={isVideo ? t.mobileVideoPosterHint : t.mobileHint}
              accept={IMAGE_ACCEPT}
              slot={slots.mobile}
              onPick={(f) => pick("mobile", f)}
              onRemove={() => patch("mobile", emptySlot())}
            />
          </fieldset>

          <div className="flex flex-col gap-6">
            <fieldset className="flex flex-col gap-3">
              <legend className="mb-3 text-[14px] font-bold uppercase tracking-wide text-muted-foreground">
                {t.texts}
              </legend>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label={t.altRu}
                  value={texts.alt_ru}
                  maxLength={200}
                  required
                  onChange={setText("alt_ru")}
                />
                <Field
                  label={t.altEn}
                  value={texts.alt_en}
                  maxLength={200}
                  onChange={setText("alt_en")}
                />
              </div>
              <p className="-mt-1 text-[13px] text-muted-foreground">{t.altHint}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field
                  label={t.placeRu}
                  value={texts.place_label_ru}
                  maxLength={120}
                  onChange={setText("place_label_ru")}
                />
                <Field
                  label={t.placeEn}
                  value={texts.place_label_en}
                  maxLength={120}
                  onChange={setText("place_label_en")}
                />
              </div>
              <p className="-mt-1 text-[13px] text-muted-foreground">{t.placeHint}</p>
              <Field
                label={t.placeHref}
                hint={t.placeHrefHint}
                value={texts.place_href}
                maxLength={500}
                placeholder="/tours?q=Сон-Куль"
                onChange={setText("place_href")}
              />
            </fieldset>

            {!initial?.is_active ? (
              <label className="flex cursor-pointer items-start gap-3 rounded-[12px] border border-border bg-secondary/50 p-3">
                <input
                  type="checkbox"
                  checked={activate}
                  onChange={(e) => setActivate(e.target.checked)}
                  className="mt-0.5 h-4 w-4 accent-primary"
                />
                <span className="flex flex-col gap-0.5">
                  <span className="text-[14px] font-semibold text-foreground">{t.makeActive}</span>
                  <span className="text-[13px] text-muted-foreground">{t.makeActiveHint}</span>
                </span>
              </label>
            ) : null}
          </div>
        </div>
      </div>

      {error ? <FormAlert>{error}</FormAlert> : null}
      <div className="flex flex-wrap justify-end gap-2 border-t border-border pt-4">
        <button
          type="button"
          onClick={cancel}
          disabled={save.isPending}
          className={cn(
            dialogButton,
            "border border-border bg-card text-foreground hover:bg-secondary",
          )}
        >
          {t.cancel}
        </button>
        <button
          type="submit"
          disabled={save.isPending || busy}
          className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
        >
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {t.save}
        </button>
      </div>
    </form>
  );
}

/** A saved video as a file, to take a frame from it (no file picked in this form). */
async function fetchVideo(url: string): Promise<File | null> {
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return new File([await res.blob()], "video.mp4", { type: "video/mp4" });
  } catch {
    return null;
  }
}

function Field({
  label,
  hint,
  value,
  onChange,
  required,
  ...props
}: {
  label: string;
  hint?: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
  maxLength?: number;
  placeholder?: string;
}) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] font-semibold text-foreground">
        {label}
        {required ? <span className="text-destructive"> *</span> : null}
      </span>
      <input
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-required={required || undefined}
        className={inputClass}
        {...props}
      />
      {hint ? <span className="text-[13px] text-muted-foreground">{hint}</span> : null}
    </label>
  );
}
