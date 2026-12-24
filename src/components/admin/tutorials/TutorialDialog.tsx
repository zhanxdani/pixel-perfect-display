import { Clapperboard, ImagePlus, Loader2, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Field, LangFields } from "@/components/admin/about/AboutAdminUi";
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
import { Progress } from "@/components/ui/progress";
import { Switch } from "@/components/ui/switch";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import { MediaFileError } from "@/lib/livingHome";
import {
  removeTutorialFiles,
  TUTORIAL_AUDIENCES,
  TUTORIAL_LIMITS,
  tutorialPayload,
  uploadPosterFromVideo,
  uploadTutorialPoster,
  uploadTutorialVideo,
  useSaveTutorial,
  type TutorialAudience,
  type TutorialPayload,
  type TutorialVideo,
} from "@/lib/tutorials";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.tutorials;
const f = t.form;

const EMPTY: TutorialPayload = {
  slug: "",
  audience: "tourist",
  title_ru: "",
  title_en: "",
  title_ky: "",
  description_ru: "",
  description_en: "",
  description_ky: "",
  video_url: null,
  youtube_url: "",
  poster_url: null,
  duration_seconds: null,
  is_active: true,
};

/**
 * Adding or editing a video guide (docs/tutorials.md). Files uploaded here
 * and then not saved (cancel, or replaced again) are removed; a saved
 * replacement removes the previous file (useSaveTutorial).
 */
export function TutorialDialog({
  value,
  onClose,
}: {
  /** "new", a tutorial to edit, or null when closed. */
  value: TutorialVideo | "new" | null;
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
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-[720px] overflow-y-auto rounded-[16px]">
        {shown ? (
          <TutorialForm
            key={shown === "new" ? "new" : shown.id}
            tutorial={shown === "new" ? null : shown}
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

function TutorialForm({
  tutorial,
  onClose,
  registerClose,
}: {
  tutorial: TutorialVideo | null;
  onClose: () => void;
  registerClose: (fn: () => void) => void;
}) {
  const save = useSaveTutorial();
  const [form, setForm] = useState<TutorialPayload>(tutorial ? tutorialPayload(tutorial) : EMPTY);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [videoProgress, setVideoProgress] = useState<number | null>(null);
  const [videoError, setVideoError] = useState<string | null>(null);
  const [posterBusy, setPosterBusy] = useState(false);
  const [posterError, setPosterError] = useState<string | null>(null);
  // Files uploaded in this form: removed unless the save keeps them.
  const uploaded = useRef<string[]>([]);
  // The last picked video file: «Взять кадр из видео» works from it.
  const videoFile = useRef<File | null>(null);
  const videoInput = useRef<HTMLInputElement>(null);
  const posterInput = useRef<HTMLInputElement>(null);
  const set = <K extends keyof TutorialPayload>(key: K, v: TutorialPayload[K]) =>
    setForm((s) => ({ ...s, [key]: v }));

  const uploading = videoProgress !== null || posterBusy;
  const busy = save.isPending || uploading;

  // Closing without saving: the fresh uploads are not needed.
  const cancel = () => {
    if (busy) return;
    void removeTutorialFiles(uploaded.current);
    onClose();
  };
  useEffect(() => {
    registerClose(cancel);
  });

  /** A new file replaces a previous unsaved upload of the same kind. */
  const replaceUpload = (previous: string | null, next: string) => {
    if (previous && uploaded.current.includes(previous)) void removeTutorialFiles([previous]);
    uploaded.current = [...uploaded.current.filter((u) => u !== previous), next];
  };

  const pickVideo = async (file: File) => {
    setVideoError(null);
    setVideoProgress(0);
    try {
      const { url, duration } = await uploadTutorialVideo(file, setVideoProgress);
      replaceUpload(form.video_url, url);
      videoFile.current = file;
      set("video_url", url);
      if (duration) set("duration_seconds", duration);
    } catch (e) {
      setVideoError(e instanceof MediaFileError ? e.message : f.uploadFailed);
    } finally {
      setVideoProgress(null);
    }
  };

  const pickPoster = async (file: File | null) => {
    setPosterError(null);
    setPosterBusy(true);
    try {
      const url = file
        ? await uploadTutorialPoster(file)
        : await uploadPosterFromVideo(videoFile.current!);
      replaceUpload(form.poster_url, url);
      set("poster_url", url);
    } catch (e) {
      setPosterError(e instanceof MediaFileError ? e.message : f.uploadFailed);
    } finally {
      setPosterBusy(false);
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const payload: TutorialPayload = {
      ...form,
      title_ru: form.title_ru.trim(),
      youtube_url: form.youtube_url.trim(),
      slug: form.slug.trim().toLowerCase(),
    };
    setForm(payload);
    if (!payload.title_ru || payload.title_ru.length > 120) {
      setTitleError(f.titleRequired);
      return;
    }
    setTitleError(null);
    save.mutate(
      {
        id: tutorial?.id ?? null,
        payload,
        discard: [tutorial?.video_url, tutorial?.poster_url, ...uploaded.current],
      },
      {
        onSuccess: () => {
          uploaded.current = [];
          toast.success(tutorial ? t.saved : t.created);
          onClose();
        },
        onError: (err) => setFormError(errorText(err) || ru.auth.errors.generic),
      },
    );
  };

  const fileButton = cn(
    dialogButton,
    "border border-border bg-card text-foreground hover:bg-secondary",
  );
  const ghostButton =
    "inline-flex h-11 lg:h-10 items-center gap-1 rounded-[10px] px-3 text-[14px] font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground disabled:opacity-60";

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-5">
      <DialogHeader>
        <DialogTitle className="text-[20px]">
          {tutorial ? f.editTitle.replace("{name}", tutorial.title_ru ?? "") : f.createTitle}
        </DialogTitle>
        <DialogDescription className="text-[14px]">{t.hint}</DialogDescription>
      </DialogHeader>
      {formError ? <FormAlert>{formError}</FormAlert> : null}

      <LangFields
        id="tutorial-title"
        label={`${f.title} *`}
        field="title"
        value={form}
        maxLength={120}
        onChange={(key, v) => {
          set(key, v);
          if (key === "title_ru") setTitleError(null);
        }}
      />
      {titleError ? (
        <p role="alert" className="-mt-3 text-[13px] text-destructive">
          {titleError}
        </p>
      ) : null}
      <LangFields
        id="tutorial-description"
        label={f.description}
        hint={f.descriptionHint}
        field="description"
        value={form}
        rows={3}
        maxLength={600}
        onChange={(key, v) => set(key, v)}
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="tutorial-audience" label={f.audience}>
          <select
            id="tutorial-audience"
            value={form.audience}
            onChange={(e) => set("audience", e.target.value as TutorialAudience)}
            className={cn(dialogField, "h-10")}
          >
            {TUTORIAL_AUDIENCES.map((a) => (
              <option key={a} value={a}>
                {t.audiences[a]}
              </option>
            ))}
          </select>
        </Field>
        <Field id="tutorial-slug" label={f.slug} hint={f.slugHint}>
          <input
            id="tutorial-slug"
            value={form.slug}
            maxLength={60}
            autoCapitalize="none"
            spellCheck={false}
            onChange={(e) => set("slug", e.target.value.toLowerCase())}
            className={cn(dialogField, "h-10")}
          />
        </Field>
      </div>

      {/* The video file. */}
      <div className="flex flex-col gap-1.5">
        <span id="tutorial-video-label" className="text-[13px] font-semibold text-foreground">
          {f.video}
        </span>
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-28 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[12px] border border-border bg-background">
            {videoProgress !== null ? (
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            ) : form.video_url ? (
              <video
                src={`${form.video_url}#t=0.1`}
                muted
                playsInline
                preload="metadata"
                className="h-full w-full object-cover"
              />
            ) : (
              <Clapperboard className="h-6 w-6 text-muted-foreground" />
            )}
          </span>
          <button
            type="button"
            onClick={() => videoInput.current?.click()}
            disabled={busy}
            className={fileButton}
          >
            {videoProgress !== null
              ? f.videoUploading.replace("{n}", String(Math.round(videoProgress)))
              : form.video_url
                ? f.videoReplace
                : f.videoUpload}
          </button>
          {form.video_url ? (
            <button
              type="button"
              onClick={() => {
                set("video_url", null);
                videoFile.current = null;
              }}
              disabled={busy}
              className={ghostButton}
            >
              <X className="h-4 w-4" />
              {f.videoRemove}
            </button>
          ) : null}
          <input
            ref={videoInput}
            type="file"
            accept={TUTORIAL_LIMITS.videoType}
            className="sr-only"
            tabIndex={-1}
            aria-labelledby="tutorial-video-label"
            data-testid="tutorial-video-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void pickVideo(file);
            }}
          />
        </div>
        {videoProgress !== null ? (
          <Progress value={videoProgress} className="h-1.5 max-w-xs" />
        ) : null}
        {videoError ? (
          <p role="alert" className="text-[13px] text-destructive">
            {videoError}
          </p>
        ) : (
          <p className="text-[13px] text-muted-foreground">{f.videoHint}</p>
        )}
      </div>

      <Field id="tutorial-youtube" label={f.youtube} hint={f.youtubeHint}>
        <input
          id="tutorial-youtube"
          inputMode="url"
          value={form.youtube_url}
          placeholder={f.youtubePlaceholder}
          onChange={(e) => set("youtube_url", e.target.value)}
          className={cn(dialogField, "h-10")}
        />
      </Field>

      {/* The poster. */}
      <div className="flex flex-col gap-1.5">
        <span id="tutorial-poster-label" className="text-[13px] font-semibold text-foreground">
          {f.poster}
        </span>
        <div className="flex flex-wrap items-center gap-3">
          <span className="flex h-28 w-16 shrink-0 items-center justify-center overflow-hidden rounded-[12px] border border-border bg-background">
            {posterBusy ? (
              <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
            ) : form.poster_url ? (
              <img src={form.poster_url} alt="" className="h-full w-full object-cover" />
            ) : (
              <ImagePlus className="h-6 w-6 text-muted-foreground" />
            )}
          </span>
          <button
            type="button"
            onClick={() => posterInput.current?.click()}
            disabled={busy}
            className={fileButton}
          >
            {posterBusy
              ? f.uploading
              : form.poster_url
                ? staffTexts.admin.about.replace
                : staffTexts.admin.about.upload}
          </button>
          {videoFile.current ? (
            <button
              type="button"
              onClick={() => void pickPoster(null)}
              disabled={busy}
              className={fileButton}
            >
              {f.posterFromVideo}
            </button>
          ) : null}
          {form.poster_url ? (
            <button
              type="button"
              onClick={() => set("poster_url", null)}
              disabled={busy}
              className={ghostButton}
            >
              <X className="h-4 w-4" />
              {staffTexts.admin.about.remove}
            </button>
          ) : null}
          <input
            ref={posterInput}
            type="file"
            accept={TUTORIAL_LIMITS.imageTypes.join(",")}
            className="sr-only"
            tabIndex={-1}
            aria-labelledby="tutorial-poster-label"
            data-testid="tutorial-poster-input"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) void pickPoster(file);
            }}
          />
        </div>
        {posterError ? (
          <p role="alert" className="text-[13px] text-destructive">
            {posterError}
          </p>
        ) : (
          <p className="text-[13px] text-muted-foreground">{f.posterHint}</p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="tutorial-duration" label={f.duration} hint={f.durationHint}>
          <input
            id="tutorial-duration"
            type="number"
            inputMode="numeric"
            min={1}
            max={TUTORIAL_LIMITS.videoMaxSeconds}
            value={form.duration_seconds ?? ""}
            onChange={(e) =>
              set("duration_seconds", e.target.value === "" ? null : Number(e.target.value))
            }
            className={cn(dialogField, "h-10")}
          />
        </Field>
        <label className="flex items-center justify-between gap-4 self-end rounded-[12px] border border-border px-4 py-2.5">
          <span className="text-[14px] font-semibold text-foreground">{f.active}</span>
          <Switch checked={form.is_active} onCheckedChange={(v) => set("is_active", v)} />
        </label>
      </div>

      <DialogFooter className="gap-2 sm:gap-2">
        <button type="button" onClick={cancel} disabled={busy} className={fileButton}>
          {f.cancel}
        </button>
        <button
          type="submit"
          disabled={busy}
          className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
        >
          {save.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {tutorial ? f.save : f.create}
        </button>
      </DialogFooter>
    </form>
  );
}
