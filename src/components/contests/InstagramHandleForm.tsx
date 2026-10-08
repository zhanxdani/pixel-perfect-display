import { useEffect, useState, type FormEvent } from "react";
import { FormAlert, SubmitButton } from "@/components/auth/AuthForm";
import { useLang, useT } from "@/i18n";
import { trackContestInstagramSet } from "@/lib/analytics";
import { contestErrorMessage, normalizeInstagramHandle, useSetInstagram } from "@/lib/contests";
import { errorCode } from "@/lib/errors";
import { cn } from "@/lib/utils";

/**
 * The Instagram handle with an @ prefix, saved by set_instagram_handle().
 * On the contest page (inline) and in the profile; empty removes it.
 */
export function InstagramHandleForm({
  initial,
  source,
  required = false,
  onSaved,
  className,
}: {
  initial: string | null;
  source: "contest" | "profile";
  /** The contest needs it: an empty field is not saved. */
  required?: boolean;
  onSaved?: (handle: string | null) => void;
  className?: string;
}) {
  const lang = useLang();
  const t = useT().contests.instagram;
  const save = useSetInstagram();
  const [value, setValue] = useState(initial ?? "");
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => setValue(initial ?? ""), [initial]);

  const id = `instagram-${source}`;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaved(null);
    const raw = value.trim();
    if (!raw && required) return setError(t.invalid);
    if (raw && !normalizeInstagramHandle(raw)) return setError(t.invalid);
    save.mutate(raw, {
      onSuccess: (handle) => {
        setValue(handle ?? "");
        setSaved(handle ? t.saved : t.removed);
        trackContestInstagramSet(source);
        onSaved?.(handle);
      },
      onError: (err) => {
        const code = errorCode(err);
        setError(
          code === "instagram_taken"
            ? t.taken
            : code === "instagram_invalid"
              ? t.invalid
              : contestErrorMessage(err, lang),
        );
      },
    });
  };

  return (
    <form onSubmit={onSubmit} noValidate className={cn("flex flex-col gap-2", className)}>
      {/* The profile shows the label as its section heading. */}
      <label
        htmlFor={id}
        className={cn(
          "text-[15px] font-semibold text-foreground",
          source === "profile" && "sr-only",
        )}
      >
        {source === "profile" ? t.profileLabel : t.label}
      </label>
      <div className="flex flex-col gap-2 sm:flex-row">
        <div className="relative flex-1">
          <span
            aria-hidden
            className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[16px] text-muted-foreground"
          >
            @
          </span>
          <input
            id={id}
            value={value}
            onChange={(e) => setValue(e.target.value.replace(/^@+/, ""))}
            placeholder={t.placeholder}
            autoComplete="off"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={120}
            aria-invalid={!!error}
            aria-describedby={`${id}-hint`}
            className="h-12 w-full rounded-[12px] border border-input bg-card pl-9 pr-4 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20 aria-[invalid=true]:border-destructive"
          />
        </div>
        <SubmitButton loading={save.isPending} className="sm:w-auto sm:px-6">
          {t.save}
        </SubmitButton>
      </div>
      <p id={`${id}-hint`} className="text-[14px] text-muted-foreground">
        {t.hint}
      </p>
      {error ? <FormAlert>{error}</FormAlert> : null}
      {saved && !error ? <FormAlert tone="success">{saved}</FormAlert> : null}
    </form>
  );
}
