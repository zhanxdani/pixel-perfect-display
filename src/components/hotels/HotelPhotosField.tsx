import { ImagePlus, Loader2, Star, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useT } from "@/i18n";
import {
  HOTEL_PHOTO,
  HotelPhotoError,
  removeHotelPhotos,
  uploadHotelPhoto,
} from "@/lib/hotelCabinet";
import { cn } from "@/lib/utils";

/**
 * The photos of an application, a property or a place (docs/hotels-plan.md,
 * О3): they upload to the account's folder of the bucket `hotels` as soon as
 * they are picked; the first one is the main one. A photo uploaded here and
 * removed, or left unsaved when the form closes, is deleted from the bucket
 * (one the database keeps stays all the same).
 */
export function HotelPhotosField({
  id,
  label,
  hint,
  error,
  photos,
  saved,
  max,
  onChange,
  onBusy,
}: {
  id: string;
  label: string;
  hint: string;
  error?: string | undefined;
  photos: string[];
  /** The photos the database already has: never deleted from here. */
  saved: readonly string[];
  max: number;
  onChange: (next: string[]) => void;
  /** Uploads under way: the form waits for them. */
  onBusy?: (busy: boolean) => void;
}) {
  const t = useT().hotels.photos;
  const input = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<{ key: string; name: string }[]>([]);
  const [problem, setProblem] = useState<string | null>(null);
  /** Uploaded in this form and not saved yet. */
  const fresh = useRef(new Set<string>());
  const savedRef = useRef(saved);
  savedRef.current = saved;
  // The latest list for the uploads that finish one after another.
  const photosRef = useRef(photos);
  photosRef.current = photos;

  useEffect(() => {
    onBusy?.(pending.length > 0);
  }, [pending.length, onBusy]);

  /** The form is closed: what arrives after that is nobody's. */
  const closed = useRef(false);
  useEffect(() => {
    const uploaded = fresh.current;
    closed.current = false;
    return () => {
      closed.current = true;
      const unsaved = [...uploaded].filter((u) => !savedRef.current.includes(u));
      if (unsaved.length) void removeHotelPhotos(unsaved);
    };
  }, []);

  const pick = (files: File[]) => {
    setProblem(null);
    const room = max - photosRef.current.length - pending.length;
    if (files.length > room) setProblem(t.limit.replace("{max}", String(max)));
    for (const file of files.slice(0, Math.max(0, room))) {
      const key = crypto.randomUUID();
      setPending((p) => [...p, { key, name: file.name }]);
      uploadHotelPhoto(file)
        .then((url) => {
          if (closed.current) return void removeHotelPhotos([url]);
          fresh.current.add(url);
          const next = [...photosRef.current, url];
          photosRef.current = next;
          onChange(next);
        })
        .catch((e: unknown) => setProblem(t[e instanceof HotelPhotoError ? e.reason : "failed"]))
        .finally(() => setPending((p) => p.filter((x) => x.key !== key)));
    }
  };

  const remove = (url: string) => {
    onChange(photos.filter((u) => u !== url));
    if (fresh.current.has(url) && !saved.includes(url)) {
      fresh.current.delete(url);
      void removeHotelPhotos([url]);
    }
  };

  const makeMain = (url: string) => onChange([url, ...photos.filter((u) => u !== url)]);

  const shown = error ?? problem;
  const full = photos.length + pending.length >= max;

  return (
    <div className="flex flex-col gap-2">
      <span id={`${id}-label`} className="text-[15px] font-semibold text-foreground">
        {label}
      </span>
      <ul
        className="grid grid-cols-3 gap-2.5 sm:grid-cols-4"
        aria-labelledby={`${id}-label`}
        data-testid={`${id}-list`}
      >
        {photos.map((url, i) => (
          <li
            key={url}
            className="relative aspect-square overflow-hidden rounded-[12px] border border-border bg-muted"
          >
            <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
            {i === 0 ? (
              <span className="absolute bottom-1.5 left-1.5 rounded-full bg-primary px-2 py-0.5 text-[11px] font-bold text-primary-foreground">
                {t.main}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => makeMain(url)}
                title={t.makeMain}
                aria-label={`${t.makeMain}: ${i + 1}`}
                className="absolute bottom-1.5 left-1.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-card/90 text-foreground shadow-sm transition-colors duration-150 hover:bg-card"
              >
                <Star className="h-4 w-4" aria-hidden />
              </button>
            )}
            <button
              type="button"
              onClick={() => remove(url)}
              aria-label={t.remove.replace("{n}", String(i + 1))}
              className="absolute right-1.5 top-1.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-card/90 text-foreground shadow-sm transition-colors duration-150 hover:bg-card"
            >
              <X className="h-4 w-4" aria-hidden />
            </button>
          </li>
        ))}
        {pending.map((p) => (
          <li
            key={p.key}
            className="flex aspect-square flex-col items-center justify-center gap-1.5 rounded-[12px] border border-border bg-muted text-muted-foreground"
          >
            <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
            <span className="text-[12px]">{t.uploading}</span>
          </li>
        ))}
        {!full ? (
          <li>
            <button
              type="button"
              id={id}
              onClick={() => input.current?.click()}
              aria-describedby={shown ? `${id}-error` : `${id}-hint`}
              className={cn(
                "flex aspect-square w-full flex-col items-center justify-center gap-1.5 rounded-[12px] border-[1.5px] border-dashed bg-card px-2 text-center text-[13px] font-semibold text-primary transition-colors duration-150 hover:bg-secondary",
                shown ? "border-destructive" : "border-primary/40",
              )}
            >
              <ImagePlus className="h-6 w-6" aria-hidden />
              {t.add}
            </button>
          </li>
        ) : null}
      </ul>
      <input
        ref={input}
        type="file"
        multiple
        accept={HOTEL_PHOTO.accept}
        className="sr-only"
        tabIndex={-1}
        aria-labelledby={`${id}-label`}
        data-testid={`${id}-input`}
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          e.target.value = "";
          if (files.length) pick(files);
        }}
      />
      {shown ? (
        <p id={`${id}-error`} role="alert" className="text-[14px] text-destructive">
          {shown}
        </p>
      ) : (
        <p id={`${id}-hint`} className="text-[14px] text-muted-foreground">
          {hint}
        </p>
      )}
    </div>
  );
}
