import { Loader2 } from "lucide-react";
import { useState } from "react";
import { TelegramLogo } from "@/components/auth/TelegramLogo";
import { TelegramSignInDialog } from "@/components/auth/TelegramSignInDialog";
import { useLang, useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { startTelegramSignIn, type TelegramIntentMode } from "@/lib/telegram";
import { useMiniApp } from "@/lib/tma";

export { TelegramLogo };

/**
 * «Войти через Telegram»: the same size and look as the Google button. On the
 * site it first shows what is about to happen (TelegramSignInDialog); inside
 * the Telegram Mini App there is no trip to explain, so it signs in at once.
 */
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
  const inTelegram = useMiniApp().active;
  const [guide, setGuide] = useState(false);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const onClick = async () => {
    setError(null);
    if (!inTelegram) {
      setGuide(true);
      return;
    }
    setPending(true);
    const result = await startTelegramSignIn({ ...(mode ? { mode } : {}), redirect, lang });
    // Redirected: the return page takes over.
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
        aria-haspopup={inTelegram ? undefined : "dialog"}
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
      <TelegramSignInDialog open={guide} onOpenChange={setGuide} mode={mode} redirect={redirect} />
    </div>
  );
}
