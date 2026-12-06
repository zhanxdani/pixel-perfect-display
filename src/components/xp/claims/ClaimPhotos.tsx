import { ImageOff, ImagePlus, Loader2, X } from "lucide-react";
import type { ClaimPhotoPicker } from "@/components/xp/claims/useClaimPhotoPicker";
import { useT } from "@/i18n";
import { fill, useClaimPhotoUrl } from "@/lib/xpClaims";
import { cn } from "@/lib/utils";

/*
 * Photos of a hike claim (docs/xp-claims.md): picked, fingerprinted and
 * resized in the browser right away; uploaded only when the claim is sent,
 * so an abandoned form leaves no files in the bucket.
 */

export function ClaimPhotoField({
  id,
  picker,
  hint,
}: {
  id: string;
  picker: ClaimPhotoPicker;
  hint?: string | undefined;
}) {
  const t = useT().xpClaims;
  return (
    <div className="flex flex-col gap-3">
      {picker.items.length ? (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {picker.items.map((item, i) => (
            <li
              key={item.key}
              className="relative aspect-square overflow-hidden rounded-[12px] border border-border bg-muted"
            >
              {item.photo ? (
                <img
                  src={item.photo.previewUrl}
                  alt={fill(t.photoN, { n: i + 1 })}
                  className="h-full w-full object-cover"
                />
              ) : item.error ? (
                <span className="flex h-full w-full items-center justify-center text-destructive">
                  <ImageOff className="h-6 w-6" aria-hidden />
                </span>
              ) : (
                <span
                  className="flex h-full w-full items-center justify-center text-muted-foreground"
                  role="status"
                >
                  <Loader2 className="h-6 w-6 animate-spin" aria-hidden />
                  <span className="sr-only">{t.preparing}</span>
                </span>
              )}
              <button
                type="button"
                onClick={() => picker.remove(item.key)}
                aria-label={fill(t.removePhoto, { n: i + 1 })}
                className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-card/90 text-foreground shadow-md hover:bg-card"
              >
                <X className="h-4 w-4" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {!picker.full ? (
        <label
          className={cn(
            "inline-flex h-11 w-fit cursor-pointer items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-primary transition-colors duration-150 hover:bg-secondary",
            "focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary",
          )}
        >
          <ImagePlus className="h-4 w-4" aria-hidden />
          <span>{t.addPhoto}</span>
          <input
            id={id}
            type="file"
            accept="image/*"
            multiple
            className="sr-only"
            aria-describedby={hint ? `${id}-hint` : undefined}
            onChange={(e) => {
              if (e.target.files?.length) picker.add(e.target.files);
              e.target.value = "";
            }}
          />
        </label>
      ) : null}
      {hint ? (
        <p id={`${id}-hint`} className="text-[14px] text-muted-foreground">
          {hint}
        </p>
      ) : null}
    </div>
  );
}

/** A photo from the private bucket, by a short-lived link. */
export function StoredClaimPhoto({
  path,
  alt,
  className,
  link = false,
}: {
  path: string;
  alt: string;
  className?: string;
  /** Opens the photo in full in a new tab. */
  link?: boolean;
}) {
  const url = useClaimPhotoUrl(path).data;
  const box = cn(
    "block aspect-square overflow-hidden rounded-[10px] border border-border bg-muted",
    className,
  );
  if (!url) return <span className={box} aria-hidden />;
  const img = <img src={url} alt={alt} loading="lazy" className="h-full w-full object-cover" />;
  return link ? (
    <a href={url} target="_blank" rel="noreferrer" className={box}>
      {img}
    </a>
  ) : (
    <span className={box}>{img}</span>
  );
}
