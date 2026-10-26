import { Loader2 } from "lucide-react";
import { useEffect, useRef, useState, type PointerEvent } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { useLang, useT } from "@/i18n";

/** On-screen crop circle diameter, px. */
const VIEWPORT = 260;
/** Output image side, px (square; shown as a circle everywhere). */
const OUTPUT = 512;
const MAX_ZOOM = 3;

type Offset = { x: number; y: number };

/**
 * Crop dialog: the image covers a circular (or rounded-square) viewport; the user drags it and
 * zooms, and gets back a square WebP (JPEG fallback) of the visible area.
 */
export function AvatarCropDialog({
  file,
  onCancel,
  onConfirm,
  title,
  shape = "circle",
}: {
  file: File | null;
  onCancel: () => void;
  onConfirm: (blob: Blob) => Promise<void>;
  title?: string;
  /** Visual crop frame; the output is always a square image. */
  shape?: "circle" | "rounded";
}) {
  const t = useT().cabinet.account.profile.photo;
  const heading = title ?? t.cropTitle;
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [error, setError] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState<Offset>({ x: 0, y: 0 });
  const [saving, setSaving] = useState(false);
  const drag = useRef<{ pointerId: number; start: Offset; origin: Offset } | null>(null);

  useEffect(() => {
    setImage(null);
    setError(false);
    setZoom(1);
    setOffset({ x: 0, y: 0 });
    if (!file) return;
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => setImage(img);
    img.onerror = () => setError(true);
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const baseScale = image ? VIEWPORT / Math.min(image.naturalWidth, image.naturalHeight) : 1;
  const width = image ? image.naturalWidth * baseScale * zoom : VIEWPORT;
  const height = image ? image.naturalHeight * baseScale * zoom : VIEWPORT;

  const clamp = (o: Offset, w = width, h = height): Offset => {
    const maxX = (w - VIEWPORT) / 2;
    const maxY = (h - VIEWPORT) / 2;
    return {
      x: Math.max(-maxX, Math.min(maxX, o.x)),
      y: Math.max(-maxY, Math.min(maxY, o.y)),
    };
  };

  const onZoom = (value: number) => {
    if (!image) return;
    const w = image.naturalWidth * baseScale * value;
    const h = image.naturalHeight * baseScale * value;
    // Keep the same point under the centre while zooming.
    const ratio = value / zoom;
    setZoom(value);
    setOffset((o) => clamp({ x: o.x * ratio, y: o.y * ratio }, w, h));
  };

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (!image) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      pointerId: e.pointerId,
      start: { x: e.clientX, y: e.clientY },
      origin: offset,
    };
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || d.pointerId !== e.pointerId) return;
    setOffset(
      clamp({ x: d.origin.x + e.clientX - d.start.x, y: d.origin.y + e.clientY - d.start.y }),
    );
  };
  const onPointerUp = () => {
    drag.current = null;
  };

  const left = VIEWPORT / 2 - width / 2 + offset.x;
  const top = VIEWPORT / 2 - height / 2 + offset.y;

  const save = async () => {
    if (!image) return;
    const canvas = document.createElement("canvas");
    canvas.width = OUTPUT;
    canvas.height = OUTPUT;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const k = OUTPUT / VIEWPORT;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(image, left * k, top * k, width * k, height * k);
    const blob = await toBlob(canvas);
    if (!blob) return;
    setSaving(true);
    try {
      await onConfirm(blob);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={!!file} onOpenChange={(open) => !open && !saving && onCancel()}>
      <DialogContent className="max-w-[400px] rounded-[16px]">
        <DialogHeader>
          <DialogTitle className="text-[20px]">{heading}</DialogTitle>
          <DialogDescription>{t.cropHint}</DialogDescription>
        </DialogHeader>

        <div className="flex flex-col items-center gap-6 py-2">
          <div
            className={cn(
              "relative touch-none select-none overflow-hidden bg-muted ring-1 ring-border",
              shape === "circle" ? "rounded-full" : "rounded-[24px]",
            )}
            style={{ width: VIEWPORT, height: VIEWPORT, cursor: image ? "grab" : "default" }}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={onPointerUp}
          >
            {image ? (
              <img
                src={image.src}
                alt=""
                draggable={false}
                className="pointer-events-none absolute max-w-none"
                style={{ left, top, width, height }}
              />
            ) : error ? (
              <p className="flex h-full items-center justify-center px-8 text-center text-[14px] text-destructive">
                {t.loadError}
              </p>
            ) : (
              <span className="flex h-full items-center justify-center text-muted-foreground">
                <Loader2 className="h-6 w-6 animate-spin" />
              </span>
            )}
          </div>

          <label className="flex w-full flex-col gap-3">
            <span className="text-[14px] font-semibold text-foreground">{t.zoom}</span>
            <Slider
              min={1}
              max={MAX_ZOOM}
              step={0.01}
              value={[zoom]}
              onValueChange={([v]) => v !== undefined && onZoom(v)}
              disabled={!image}
              aria-label={t.zoom}
            />
          </label>
        </div>

        <DialogFooter className="gap-2 sm:gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={saving}
            className="inline-flex h-11 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
          >
            {t.cancel}
          </button>
          <button
            type="button"
            onClick={save}
            disabled={!image || saving}
            className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.save}
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function toBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (webp) => {
        // Browsers without WebP encoding fall back to PNG; prefer JPEG then.
        if (webp && webp.type === "image/webp") return resolve(webp);
        canvas.toBlob(resolve, "image/jpeg", 0.9);
      },
      "image/webp",
      0.9,
    );
  });
}
