import { FileVideo, ImageOff, Loader2, Upload, X } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";
import { rowButton } from "@/components/admin/AdminUi";
import { Progress } from "@/components/ui/progress";
import staffTexts from "@/i18n/staffTexts";
import { cn } from "@/lib/utils";
import type { SlotState } from "@/components/admin/home/slot";

const t = staffTexts.admin.home;

export function FileSlot({
  name,
  label,
  hint,
  accept,
  slot,
  video = false,
  onPick,
  onRemove,
  extra,
}: {
  /** The file input's name (hero-image, hero-poster, …). */
  name: string;
  label: string;
  hint: string;
  accept: string;
  slot: SlotState;
  /** Shows a video thumbnail instead of a photo. */
  video?: boolean;
  onPick: (file: File) => void;
  /** Only for optional files. */
  onRemove?: (() => void) | undefined;
  /** More buttons («Взять кадр из видео»). */
  extra?: ReactNode;
}) {
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-start gap-3">
        <span className="flex h-16 w-28 shrink-0 items-center justify-center overflow-hidden rounded-[8px] bg-muted text-muted-foreground">
          {slot.url ? (
            video ? (
              <video
                // «#t=0.1»: Safari on iPhone shows that frame instead of an empty box.
                src={`${slot.url}#t=0.1`}
                muted
                playsInline
                preload="metadata"
                className="h-full w-full object-cover"
              />
            ) : (
              <img src={slot.url} alt="" className="h-full w-full object-cover" />
            )
          ) : video ? (
            <FileVideo className="h-5 w-5" />
          ) : (
            <ImageOff className="h-5 w-5" />
          )}
        </span>
        <div className="flex min-w-0 flex-1 flex-col gap-1">
          <span id={id} className="text-[14px] font-semibold text-foreground">
            {label}
          </span>
          {/* The buttons below are the controls; the input only opens the file chooser. */}
          <input
            ref={input}
            name={name}
            type="file"
            accept={accept}
            tabIndex={-1}
            aria-hidden
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0];
              e.target.value = "";
              if (file) onPick(file);
            }}
          />
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              disabled={slot.busy}
              onClick={() => input.current?.click()}
              aria-describedby={id}
              className={cn(rowButton, "-ml-2 text-primary hover:bg-secondary")}
            >
              {slot.busy ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Upload className="h-3.5 w-3.5" />
              )}
              {slot.url ? t.replace : t.choose}
            </button>
            {extra}
            {onRemove && slot.url && !slot.busy ? (
              <button
                type="button"
                onClick={onRemove}
                aria-describedby={id}
                className={cn(
                  rowButton,
                  "text-muted-foreground hover:bg-secondary hover:text-foreground",
                )}
              >
                <X className="h-3.5 w-3.5" />
                {t.remove}
              </button>
            ) : null}
          </div>
        </div>
      </div>
      {slot.busy ? (
        <div className="flex items-center gap-3" role="status">
          <Progress
            value={slot.progress ?? 0}
            aria-label={label}
            className={cn("h-1.5", slot.progress === null && "animate-pulse")}
          />
          <span className="shrink-0 text-[13px] tabular-nums text-muted-foreground">
            {slot.progress === null
              ? t.checking
              : t.uploading.replace("{n}", String(slot.progress))}
          </span>
        </div>
      ) : null}
      {slot.error ? (
        <p role="alert" className="text-[13px] text-destructive">
          {slot.error}
        </p>
      ) : (
        <p className="text-[13px] text-muted-foreground">{hint}</p>
      )}
    </div>
  );
}
