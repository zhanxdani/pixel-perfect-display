import { useCallback, useEffect, useRef, useState } from "react";
import {
  ClaimPhotoError,
  prepareClaimPhoto,
  removeClaimPhotos,
  uploadClaimPhoto,
  type ClaimPhotoInput,
  type PreparedPhoto,
} from "@/lib/xpClaims";

/*
 * The photos of a hike claim being filled in (docs/xp-claims.md): picked,
 * fingerprinted and resized in the browser at once, uploaded only when the
 * claim is sent — an abandoned form leaves no files in the bucket.
 */

type Picked = { key: string; photo: PreparedPhoto | null; error: ClaimPhotoError | null };

export function useClaimPhotoPicker(max: number) {
  const [items, setItems] = useState<Picked[]>([]);
  const urls = useRef(new Set<string>());

  useEffect(() => {
    const owned = urls.current;
    return () => owned.forEach((u) => URL.revokeObjectURL(u));
  }, []);

  const add = useCallback(
    (files: FileList | File[]) => {
      const list = Array.from(files).slice(0, Math.max(0, max - items.length));
      for (const file of list) {
        const key = crypto.randomUUID();
        setItems((prev) => [...prev, { key, photo: null, error: null }]);
        prepareClaimPhoto(file).then(
          (photo) => {
            urls.current.add(photo.previewUrl);
            setItems((prev) => prev.map((i) => (i.key === key ? { ...i, photo } : i)));
          },
          (e: unknown) => {
            const error = e instanceof ClaimPhotoError ? e : new ClaimPhotoError("decode");
            setItems((prev) => prev.map((i) => (i.key === key ? { ...i, error } : i)));
          },
        );
      }
    },
    [items.length, max],
  );

  const remove = useCallback((key: string) => {
    setItems((prev) => {
      const gone = prev.find((i) => i.key === key);
      if (gone?.photo) {
        URL.revokeObjectURL(gone.photo.previewUrl);
        urls.current.delete(gone.photo.previewUrl);
      }
      return prev.filter((i) => i.key !== key);
    });
  }, []);

  const ready = items.flatMap((i) => (i.photo ? [i.photo] : []));
  const preparing = items.some((i) => !i.photo && !i.error);
  const error = items.find((i) => i.error)?.error ?? null;

  /**
   * Uploads the ready photos to the person's folder and runs `send` with
   * them; if sending fails, the uploads are removed again.
   */
  const uploadAndSend = useCallback(
    async <T>(uid: string, send: (photos: ClaimPhotoInput[]) => Promise<T>): Promise<T> => {
      const paths: string[] = [];
      try {
        const photos: ClaimPhotoInput[] = [];
        for (const p of ready) {
          const path = await uploadClaimPhoto(uid, p);
          paths.push(path);
          photos.push({ path, sha256: p.sha256, exif: p.exif });
        }
        return await send(photos);
      } catch (e) {
        void removeClaimPhotos(paths).catch(() => undefined);
        throw e;
      }
    },
    [ready],
  );

  return { items, ready, preparing, error, add, remove, uploadAndSend, full: items.length >= max };
}

export type ClaimPhotoPicker = ReturnType<typeof useClaimPhotoPicker>;
