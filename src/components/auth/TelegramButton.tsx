import { Loader2 } from "lucide-react";
import { useState } from "react";
import { useLang, useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { startTelegramSignIn, type TelegramIntentMode } from "@/lib/telegram";

/** «Войти через Telegram»: the same size and look as the Google button. */
export function TelegramButton({
  label,
  mode,
  redirect,
  className,
}: {
  label: string;
  mode?: TelegramIntentMode;
  redirect?: string | undefined;
  className?: string;
}) {
  const dict = useT();
  const lang = useLang();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onClick = async () => {
    setError(null);
    setPending(true);
    const result = await startTelegramSignIn({ ...(mode ? { mode } : {}), redirect, lang });
    // Redirected: the browser is on its way to Telegram.
    if (result.status === "redirected") return;
    setPending(false);
    setError(
      result.status === "not_configured"
        ? dict.auth.telegram.notConfigured
        : dict.auth.telegram.failed,
    );
  };

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <button
        type="button"
        onClick={() => void onClick()}
        disabled={pending}
        className="inline-flex h-12 w-full items-center justify-center gap-3 rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? <Loader2 className="h-5 w-5 animate-spin" /> : <TelegramLogo />}
        {label}
      </button>
      {error ? (
        <p role="alert" className="text-[14px] text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}

/** Telegram's paper plane in its blue. */
export function TelegramLogo({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
      <circle cx="12" cy="12" r="12" fill="#27A7E7" />
      <path
        fill="#fff"
        d="M5.4 11.6l11.3-4.4c.5-.2 1 .1.8.9l-1.9 9c-.1.6-.5.8-1 .5l-2.9-2.1-1.4 1.3c-.2.2-.3.3-.6.3l.2-2.9 5.3-4.8c.2-.2 0-.3-.3-.1l-6.6 4.1-2.8-.9c-.6-.2-.6-.6.1-.9z"
      />
    </svg>
  );
}
