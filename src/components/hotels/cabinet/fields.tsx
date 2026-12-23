import { ArrowLeft, ChevronDown, Loader2, type LucideIcon } from "lucide-react";
import { useState, type ReactNode } from "react";
import { Field, TextInput } from "@/components/auth/AuthForm";
import { invalidProps, type FieldErrors } from "@/components/hotels/cabinet/forms";
import {
  dangerButtonClass,
  panelClass,
  pillClass,
  secondaryButtonClass,
  textareaClass,
} from "@/components/hotels/styles";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import ru from "@/i18n/ru";
import { HOTEL_LIMITS, type HotelAmenity } from "@/lib/hotelCabinet";
import { cn } from "@/lib/utils";

/*
 * The parts the forms of a property and of its places share
 * (docs/hotels-plan.md, О3).
 */

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={cn(panelClass, "flex flex-col gap-6")}>
      <h2 className="text-[20px] font-bold text-foreground md:text-[22px]">{title}</h2>
      {children}
    </section>
  );
}

export function BackButton({ onClick, children }: { onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1.5 self-start text-[15px] font-semibold text-primary hover:underline"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {children}
    </button>
  );
}

/** An empty tab: what will be here and, if there is one, the first step. */
export function EmptyPanel({
  icon: Icon,
  title,
  text,
  children,
}: {
  icon: LucideIcon;
  title: string;
  text: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn(panelClass, "flex flex-col items-start gap-4")}>
      <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
        <Icon className="h-6 w-6" aria-hidden />
      </span>
      <div>
        <h2 className="h2-display text-foreground">{title}</h2>
        <p className="mt-2 max-w-md text-[15px] text-muted-foreground">{text}</p>
      </div>
      {children}
    </div>
  );
}

/** Asks before something is lost: a deleted property, unsaved changes. */
export function ConfirmDialog({
  open,
  onOpenChange,
  title,
  text,
  confirm,
  cancel = ru.hotelCabinet.cancel,
  pending = false,
  onConfirm,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  text: string;
  confirm: string;
  cancel?: string;
  pending?: boolean;
  onConfirm: () => void;
}) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-w-[440px]">
        <AlertDialogHeader className="text-left">
          <AlertDialogTitle className="break-words">{title}</AlertDialogTitle>
          <AlertDialogDescription>{text}</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:space-x-0">
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            className={secondaryButtonClass}
          >
            {cancel}
          </button>
          <button
            type="button"
            disabled={pending}
            onClick={onConfirm}
            className={dangerButtonClass}
          >
            {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : null}
            {confirm}
          </button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** A select with the site's own arrow. */
export function SelectBox({ children }: { children: ReactNode }) {
  return (
    <span className="relative block">
      {children}
      <ChevronDown
        className="pointer-events-none absolute right-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground"
        aria-hidden
      />
    </span>
  );
}

/** One of several, as pills. */
export function Pills<V extends string>({
  name,
  legend,
  hint,
  options,
  value,
  labels,
  onChange,
}: {
  name: string;
  legend: string;
  hint?: string;
  options: readonly V[];
  value: V;
  labels: Record<V, string>;
  onChange: (value: V) => void;
}) {
  return (
    <fieldset>
      <legend className="text-[15px] font-semibold text-foreground">{legend}</legend>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {options.map((option) => (
          <label key={option} className="relative cursor-pointer">
            <input
              type="radio"
              name={name}
              value={option}
              checked={value === option}
              onChange={() => onChange(option)}
              className="peer sr-only"
            />
            <span className={pillClass}>{labels[option]}</span>
          </label>
        ))}
      </div>
      {hint ? <p className="mt-2 text-[14px] text-muted-foreground">{hint}</p> : null}
    </fieldset>
  );
}

/** Any of several: what the property or the place has. */
export function AmenityPicker({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly HotelAmenity[];
  value: string[];
  onChange: (value: string[]) => void;
}) {
  return (
    <div role="group" aria-label={label}>
      <p className="text-[15px] font-semibold text-foreground">{label}</p>
      <div className="mt-2.5 flex flex-wrap gap-2">
        {options.map((key) => {
          const on = value.includes(key);
          return (
            <button
              key={key}
              type="button"
              aria-pressed={on}
              onClick={() => onChange(on ? value.filter((x) => x !== key) : [...value, key])}
              className={cn(
                "inline-flex min-h-11 items-center rounded-[12px] border px-3.5 py-1.5 text-left text-[14px] font-medium transition-colors duration-150 lg:min-h-10",
                on
                  ? "border-primary bg-secondary font-semibold text-primary"
                  : "border-border bg-card text-foreground hover:bg-secondary",
              )}
            >
              {ru.hotels.amenities[key]}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export type Translated = {
  title_en: string;
  title_ky: string;
  description_en: string;
  description_ky: string;
};

/** The title and the description in English and Kyrgyz: folded, they are optional. */
export function Translations({
  prefix,
  value,
  errors,
  descriptionMax,
  onChange,
}: {
  prefix: string;
  value: Translated;
  errors: FieldErrors;
  descriptionMax: number;
  onChange: (key: keyof Translated, value: string) => void;
}) {
  const t = ru.hotelCabinet.form;
  // The whole form comes here: only the translations count.
  const [opened, setOpened] = useState(
    () => !!(value.title_en || value.title_ky || value.description_en || value.description_ky),
  );
  // An error inside opens it: the field must be there to be focused.
  const open = opened || !!errors["title_en"] || !!errors["title_ky"];
  return (
    <div className="rounded-[12px] border border-border">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpened(!open)}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-[15px] font-semibold text-foreground"
      >
        {t.translations}
        <ChevronDown
          className={cn("h-5 w-5 shrink-0 transition-transform", open && "rotate-180")}
          aria-hidden
        />
      </button>
      {open ? (
        <div className="flex flex-col gap-5 border-t border-border p-4">
          <p className="text-[14px] text-muted-foreground">{t.translationsHint}</p>
          {(
            [
              ["title_en", "description_en", t.titleEn, t.descriptionEn],
              ["title_ky", "description_ky", t.titleKy, t.descriptionKy],
            ] as const
          ).map(([titleKey, descriptionKey, titleLabel, descriptionLabel]) => (
            <div key={titleKey} className="flex flex-col gap-3">
              <Field id={`${prefix}-${titleKey}`} label={titleLabel} error={errors[titleKey]}>
                <TextInput
                  id={`${prefix}-${titleKey}`}
                  value={value[titleKey]}
                  maxLength={HOTEL_LIMITS.titleMax}
                  onChange={(e) => onChange(titleKey, e.target.value)}
                  {...invalidProps(prefix, titleKey, errors)}
                />
              </Field>
              <Field id={`${prefix}-${descriptionKey}`} label={descriptionLabel}>
                <textarea
                  id={`${prefix}-${descriptionKey}`}
                  rows={4}
                  value={value[descriptionKey]}
                  maxLength={descriptionMax}
                  className={textareaClass}
                  onChange={(e) => onChange(descriptionKey, e.target.value)}
                />
              </Field>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** «120 из 5000» under a long text. */
export function Counter({ text, max }: { text: string; max: number }) {
  return (
    <span className="self-end text-[13px] tabular-nums text-muted-foreground">
      {ru.hotelCabinet.form.count.replace("{n}", String(text.length)).replace("{max}", String(max))}
    </span>
  );
}
