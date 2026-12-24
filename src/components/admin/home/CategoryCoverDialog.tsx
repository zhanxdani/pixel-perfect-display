import { ImagePlus, Loader2, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { dialogButton, dialogField, rowButton } from "@/components/admin/AdminUi";
import { FocalFrame } from "@/components/admin/home/FocalFrame";
import { emptySlot, type SlotState } from "@/components/admin/home/slot";
import { FormAlert } from "@/components/auth/AuthForm";
import { Progress } from "@/components/ui/progress";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { errorText } from "@/lib/errors";
import {
  checkImageFile,
  MEDIA_LIMITS,
  MediaFileError,
  removeUnusedSiteMedia,
  uploadSitePhoto,
  useUpdateCategoryCover,
} from "@/lib/livingHome";
import { cn } from "@/lib/utils";
import type { AdminCategoryPhoto } from "@/types/living";

const t = staffTexts.admin.references;

/** A category with its photo columns (docs/living-home.md). */
export type CategoryWithCover = {
  id: string;
  name_ru: string;
  cover_url?: string | null;
  cover_alt_ru?: string | null;
  cover_alt_en?: string | null;
  cover_focal_x?: number | null;
  cover_focal_y?: number | null;
};

/**
 * «Фото» of a category: upload, replace or remove its own photo, the
 * descriptions and the focal point. Without its own photo the home page shows
 * the cover of the category's best tour (`photo`).
 */
export function CategoryCoverDialog({
  category,
  photo,
  onClose,
}: {
  category: CategoryWithCover | null;
  photo: AdminCategoryPhoto | undefined;
  onClose: () => void;
}) {
  // Keep the last category while the dialog animates closed.
  const [last, setLast] = useState(category);
  useEffect(() => {
    if (category) setLast(category);
  }, [category]);
  const shown = category ?? last;
  const close = useRef<() => void>(onClose);

  return (
    <Dialog open={!!category} onOpenChange={(v) => !v && close.current()}>
      <DialogContent className="max-h-[calc(100dvh-2rem)] max-w-[640px] overflow-y-auto rounded-[16px]">
        {shown ? (
          <CoverForm
            key={shown.id}
            category={shown}
            photo={photo}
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

function CoverForm({
  category,
  photo,
  onClose,
  registerClose,
}: {
  category: CategoryWithCover;
  photo: AdminCategoryPhoto | undefined;
  onClose: () => void;
  registerClose: (fn: () => void) => void;
}) {
  const update = useUpdateCategoryCover();
  const [slot, setSlot] = useState<SlotState>(emptySlot(category.cover_url ?? null));
  const [altRu, setAltRu] = useState(category.cover_alt_ru ?? "");
  const [altEn, setAltEn] = useState(category.cover_alt_en ?? "");
  const [focal, setFocal] = useState({
    x: category.cover_focal_x ?? 50,
    y: category.cover_focal_y ?? 50,
  });
  const [error, setError] = useState<string | null>(null);
  const uploaded = useRef<string[]>([]);
  const input = useRef<HTMLInputElement>(null);

  // Closing without saving: the uploads are not needed.
  const cancel = () => {
    if (update.isPending || slot.busy) return;
    void removeUnusedSiteMedia(uploaded.current);
    onClose();
  };
  useEffect(() => {
    registerClose(cancel);
  });

  const pick = async (file: File) => {
    setError(null);
    setSlot((s) => ({ ...s, busy: true, progress: null, error: null }));
    try {
      await checkImageFile(file, MEDIA_LIMITS.minImageWidth);
      setSlot((s) => ({ ...s, progress: 0 }));
      // WebP with smaller copies for phones (uploadSitePhoto).
      const { url, width } = await uploadSitePhoto(file, "categories", (n) =>
        setSlot((s) => ({ ...s, progress: n })),
      );
      uploaded.current.push(url);
      setSlot({ ...emptySlot(url), width });
      setFocal({ x: 50, y: 50 });
    } catch (e) {
      setSlot((s) => ({
        ...s,
        busy: false,
        progress: null,
        error: e instanceof MediaFileError ? e.message : staffTexts.admin.home.uploadFailed,
      }));
    }
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (slot.url && !altRu.trim()) return setError(t.altRequired);
    const removing = !slot.url;
    update.mutate(
      {
        categoryId: category.id,
        url: slot.url,
        altRu: altRu.trim(),
        altEn: altEn.trim(),
        focalX: focal.x,
        focalY: focal.y,
      },
      {
        onSuccess: () => {
          void removeUnusedSiteMedia(uploaded.current.filter((u) => u !== slot.url));
          toast.success(removing ? t.photoRemoved : t.photoSaved);
          onClose();
        },
        onError: (err) => setError(errorText(err) || ru.auth.errors.generic),
      },
    );
  };

  const tourPhoto = photo?.photo_source === "tour" ? photo.photo_url : null;
  const hadOwn = !!category.cover_url;

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      <DialogHeader>
        <DialogTitle className="text-[20px]">
          {t.photoTitle.replace("{name}", category.name_ru)}
        </DialogTitle>
        <DialogDescription className="text-[14px]">{t.photoHint}</DialogDescription>
      </DialogHeader>
      {error ? <FormAlert>{error}</FormAlert> : null}

      <div className="flex flex-col gap-2">
        <FocalFrame
          image={slot.url ?? tourPhoto}
          alt={slot.url ? altRu : ""}
          focalX={slot.url ? focal.x : 50}
          focalY={slot.url ? focal.y : 50}
          onFocal={slot.url ? (x, y) => setFocal({ x, y }) : undefined}
          label={`${staffTexts.admin.home.focal}: ${focal.x}% × ${focal.y}%. ${t.focalHint}`}
          className={cn("aspect-[16/9] rounded-[12px]", !slot.url && tourPhoto && "opacity-60")}
        >
          <div className="hero-overlay pointer-events-none absolute inset-0" />
          <span className="pointer-events-none absolute bottom-3 left-3 rounded-full bg-card px-3 py-1 text-[13px] font-semibold text-foreground">
            {category.name_ru}
          </span>
          {slot.busy ? (
            <span className="absolute inset-0 flex items-center justify-center gap-2 bg-background/70 text-[14px] font-semibold text-foreground">
              <Loader2 className="h-4 w-4 animate-spin" />
              {slot.progress === null
                ? staffTexts.admin.home.checking
                : t.uploading.replace("{n}", String(slot.progress))}
            </span>
          ) : null}
        </FocalFrame>
        {slot.busy && slot.progress !== null ? (
          <Progress value={slot.progress} aria-label={t.uploadPhoto} className="h-1.5" />
        ) : null}
        <p
          role={slot.error ? "alert" : undefined}
          className={cn("text-[13px]", slot.error ? "text-destructive" : "text-muted-foreground")}
        >
          {slot.error ??
            (slot.url
              ? t.focalHint
              : hadOwn
                ? t.removeNote
                : tourPhoto
                  ? t.tourPhotoNote
                  : t.noPhotoNote)}
        </p>
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <input
          ref={input}
          type="file"
          accept={MEDIA_LIMITS.imageTypes.join(",")}
          className="sr-only"
          tabIndex={-1}
          aria-hidden
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) void pick(file);
          }}
        />
        <button
          type="button"
          onClick={() => input.current?.click()}
          disabled={slot.busy || update.isPending}
          className={cn(rowButton, "-ml-2 h-11 px-3 text-primary hover:bg-secondary lg:h-10")}
        >
          <ImagePlus className="h-4 w-4" />
          {slot.url ? t.replacePhoto : t.uploadPhoto}
        </button>
        {slot.url ? (
          <button
            type="button"
            onClick={() => setSlot(emptySlot())}
            disabled={slot.busy || update.isPending}
            className={cn(rowButton, "h-11 px-3 text-destructive hover:bg-destructive/5 lg:h-10")}
          >
            <Trash2 className="h-4 w-4" />
            {t.removePhoto}
          </button>
        ) : null}
      </div>
      <p className="-mt-2 text-[13px] text-muted-foreground">{t.photoFileHint}</p>

      {slot.url ? (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold text-foreground">
              {t.altRu}
              <span className="text-destructive"> *</span>
            </span>
            <input
              value={altRu}
              maxLength={200}
              aria-required
              onChange={(e) => {
                setAltRu(e.target.value);
                setError(null);
              }}
              className={cn(dialogField, "h-10")}
            />
          </label>
          <label className="flex flex-col gap-1.5">
            <span className="text-[14px] font-semibold text-foreground">{t.altEn}</span>
            <input
              value={altEn}
              maxLength={200}
              onChange={(e) => setAltEn(e.target.value)}
              className={cn(dialogField, "h-10")}
            />
          </label>
          <p className="-mt-1 text-[13px] text-muted-foreground sm:col-span-2">{t.altHint}</p>
        </div>
      ) : null}

      <DialogFooter className="gap-2 sm:gap-2">
        <button
          type="button"
          onClick={cancel}
          disabled={update.isPending}
          className={cn(
            dialogButton,
            "border border-border bg-card text-foreground hover:bg-secondary",
          )}
        >
          {t.cancel}
        </button>
        <button
          type="submit"
          disabled={update.isPending || slot.busy || (!slot.url && !hadOwn)}
          className={cn(dialogButton, "bg-primary text-primary-foreground hover:bg-primary/90")}
        >
          {update.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          {t.save}
        </button>
      </DialogFooter>
    </form>
  );
}
