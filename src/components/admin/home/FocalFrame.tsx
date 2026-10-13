import { useRef, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { cn } from "@/lib/utils";

/*
 * A photo or a video cropped to its frame (object-fit: cover) around the focal
 * point. With `onFocal`, a click picks the point: the spot under the cursor
 * becomes the focal point, so it stays in view on any screen. The marker sits
 * at the same percentages of the frame: with object-position x% y%, the
 * picture's point x%/y% is drawn exactly there.
 */

const clamp = (n: number) => Math.min(100, Math.max(0, Math.round(n)));

export function FocalFrame({
  image,
  video,
  alt,
  focalX,
  focalY,
  onFocal,
  label,
  className,
  children,
}: {
  image: string | null;
  /** Plays muted in a loop over `image` (the poster). */
  video?: string | null;
  alt: string;
  focalX: number;
  focalY: number;
  onFocal?: ((x: number, y: number) => void) | undefined;
  /** The accessible name of the picker: what it is and the current point. */
  label?: string;
  className?: string;
  children?: ReactNode;
}) {
  const box = useRef<HTMLDivElement>(null);
  const natural = useRef<{ w: number; h: number } | null>(null);
  const position = `${focalX}% ${focalY}%`;

  const pick = (e: MouseEvent<HTMLDivElement>) => {
    if (!onFocal || !box.current) return;
    const r = box.current.getBoundingClientRect();
    const cx = e.clientX - r.left;
    const cy = e.clientY - r.top;
    const n = natural.current;
    if (!n) return onFocal(clamp((cx / r.width) * 100), clamp((cy / r.height) * 100));
    // Where the cropped picture is drawn now, then the picture's point under the cursor.
    const scale = Math.max(r.width / n.w, r.height / n.h);
    const dw = n.w * scale;
    const dh = n.h * scale;
    const ox = (r.width - dw) * (focalX / 100);
    const oy = (r.height - dh) * (focalY / 100);
    onFocal(clamp(((cx - ox) / dw) * 100), clamp(((cy - oy) / dh) * 100));
  };

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (!onFocal) return;
    const step = e.shiftKey ? 10 : 2;
    const moves: Record<string, [number, number]> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, -step],
      ArrowDown: [0, step],
    };
    const move = moves[e.key];
    if (!move) return;
    e.preventDefault();
    onFocal(clamp(focalX + move[0]), clamp(focalY + move[1]));
  };

  return (
    <div
      ref={box}
      onClick={pick}
      onKeyDown={onKey}
      {...(onFocal ? { role: "button", tabIndex: 0, "aria-label": label } : {})}
      className={cn(
        "relative isolate overflow-hidden bg-muted",
        onFocal &&
          "cursor-crosshair focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
        className,
      )}
    >
      {video ? (
        <video
          key={video}
          src={video}
          poster={image ?? undefined}
          autoPlay
          muted
          loop
          playsInline
          aria-label={alt}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget;
            natural.current = { w: v.videoWidth, h: v.videoHeight };
          }}
          className="absolute inset-0 -z-10 h-full w-full object-cover"
          style={{ objectPosition: position }}
        />
      ) : image ? (
        <img
          key={image}
          src={image}
          alt={alt}
          draggable={false}
          onLoad={(e) => {
            const img = e.currentTarget;
            natural.current = { w: img.naturalWidth, h: img.naturalHeight };
          }}
          className="absolute inset-0 -z-10 h-full w-full select-none object-cover"
          style={{ objectPosition: position }}
        />
      ) : null}
      {children}
      {onFocal && (image || video) ? (
        <span
          aria-hidden
          className="pointer-events-none absolute h-6 w-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-card bg-primary/40 shadow-[0_0_0_2px_var(--color-primary)]"
          style={{ left: `${focalX}%`, top: `${focalY}%` }}
        />
      ) : null}
    </div>
  );
}
