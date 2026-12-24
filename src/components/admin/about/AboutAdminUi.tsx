import { ImagePlus, Loader2, X } from "lucide-react";
import { useId, useRef, type ReactNode } from "react";
import { dialogField } from "@/components/admin/AdminUi";
import staffTexts from "@/i18n/staffTexts";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.about;
const LANGS = ["ru", "en", "ky"] as const;
type Lang = (typeof LANGS)[number];

/** A card of related fields on an admin tab. */
export function Section({
  title,
  hint,
  children,
  aside,
}: {
  title: string;
  hint?: string | undefined;
  children: ReactNode;
  aside?: ReactNode;
}) {
  return (
    <section className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] md:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-bold text-foreground">{title}</h2>
          {hint ? <p className="mt-1 text-[14px] text-muted-foreground">{hint}</p> : null}
        </div>
        {aside}
      </div>
      {children}
    </section>
  );
}

export function Field({
  id,
  label,
  hint,
  error,
  children,
  className,
}: {
  id: string;
  label: string;
  hint?: string | undefined;
  error?: string | undefined;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col gap-1.5", className)}>
      <label htmlFor={id} className="text-[13px] font-semibold text-foreground">
        {label}
      </label>
      {children}
      {error ? (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[13px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export const input = cn(dialogField, "h-10");
export const textarea = cn(dialogField, "resize-y");

/**
 * One text in three languages: RU, EN and KY inputs side by side (stacked on
 * a phone); the EN and KY ones remind that an empty one shows the Russian.
 */
export function LangFields<K extends string>({
  id,
  label,
  hint,
  field,
  value,
  onChange,
  rows,
  maxLength,
}: {
  id: string;
  label: string;
  hint?: string | undefined;
  field: K;
  value: Record<`${K}_${Lang}`, string | null>;
  onChange: (key: `${K}_${Lang}`, v: string) => void;
  rows?: number;
  maxLength?: number;
}) {
  return (
    <fieldset className="flex flex-col gap-2">
      <legend className="text-[13px] font-semibold text-foreground">{label}</legend>
      {hint ? <p className="-mt-1 text-[13px] text-muted-foreground">{hint}</p> : null}
      <div className="grid gap-3 md:grid-cols-3">
        {LANGS.map((lang) => {
          const key = `${field}_${lang}` as `${K}_${Lang}`;
          const props = {
            id: `${id}-${lang}`,
            lang,
            value: value[key] ?? "",
            maxLength,
            "aria-label": `${label} (${t.langs[lang]})`,
            onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
              onChange(key, e.target.value),
          };
          return (
            <div key={lang} className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold uppercase text-muted-foreground">
                {t.langs[lang]}
              </span>
              {rows ? (
                <textarea {...props} rows={rows} className={textarea} />
              ) : (
                <input {...props} className={input} />
              )}
              {lang !== "ru" && !value[key]?.trim() ? (
                <span className="text-[12px] text-muted-foreground">{t.fallbackHint}</span>
              ) : null}
            </div>
          );
        })}
      </div>
    </fieldset>
  );
}

/** A photo (or a PDF) with a preview, upload and remove buttons. */
export function FileSlot({
  label,
  hint,
  url,
  busy,
  error,
  accept,
  testId,
  preview = "wide",
  onPick,
  onRemove,
}: {
  label: string;
  hint?: string | undefined;
  url: string | null;
  busy: boolean;
  error?: string | null | undefined;
  accept: string;
  testId: string;
  preview?: "wide" | "square" | "file";
  onPick: (file: File) => void;
  onRemove?: (() => void) | undefined;
}) {
  const id = useId();
  const ref = useRef<HTMLInputElement>(null);
  return (
    <div className="flex flex-col gap-1.5">
      <span id={`${id}-label`} className="text-[13px] font-semibold text-foreground">
        {label}
      </span>
      <div className="flex flex-wrap items-center gap-3">
        <span
          className={cn(
            "flex shrink-0 items-center justify-center overflow-hidden rounded-[12px] border border-border bg-background",
            preview === "square"
              ? "h-24 w-24"
              : preview === "file"
                ? "h-12 w-40 px-3"
                : "h-24 w-40",
          )}
        >
          {busy ? (
            <Loader2 className="h-5 w-5 animate-spin text-muted-foreground" />
          ) : url && preview !== "file" ? (
            <img src={url} alt="" className="h-full w-full object-cover" />
          ) : url ? (
            <span className="truncate text-[12px] text-muted-foreground">
              {url.split("/").pop()}
            </span>
          ) : (
            <ImagePlus className="h-6 w-6 text-muted-foreground" />
          )}
        </span>
        <button
          type="button"
          onClick={() => ref.current?.click()}
          disabled={busy}
          className="inline-flex h-11 lg:h-10 items-center rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
        >
          {busy ? t.uploading : url ? t.replace : t.upload}
        </button>
        {url && onRemove ? (
          <button
            type="button"
            onClick={onRemove}
            disabled={busy}
            className="inline-flex h-11 lg:h-10 items-center gap-1 rounded-[10px] px-3 text-[14px] font-semibold text-muted-foreground hover:bg-secondary hover:text-foreground"
          >
            <X className="h-4 w-4" />
            {t.remove}
          </button>
        ) : null}
        <input
          ref={ref}
          type="file"
          accept={accept}
          className="sr-only"
          tabIndex={-1}
          aria-labelledby={`${id}-label`}
          data-testid={testId}
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = "";
            if (file) onPick(file);
          }}
        />
      </div>
      {error ? (
        <p role="alert" className="text-[13px] text-destructive">
          {error}
        </p>
      ) : hint ? (
        <p className="text-[13px] text-muted-foreground">{hint}</p>
      ) : null}
    </div>
  );
}

export function Toggle({
  label,
  checked,
  onChange,
  hint,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  hint?: string | undefined;
}) {
  return (
    <label className="flex items-center justify-between gap-4 rounded-[12px] border border-border px-4 py-3">
      <span>
        <span className="block text-[14px] font-semibold text-foreground">{label}</span>
        {hint ? <span className="block text-[13px] text-muted-foreground">{hint}</span> : null}
      </span>
      <input
        type="checkbox"
        role="switch"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="h-5 w-9 shrink-0 cursor-pointer appearance-none rounded-full bg-muted transition-colors checked:bg-primary before:block before:h-4 before:w-4 before:translate-x-0.5 before:translate-y-0.5 before:rounded-full before:bg-white before:transition-transform checked:before:translate-x-[18px]"
      />
    </label>
  );
}

export const fillText = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));
