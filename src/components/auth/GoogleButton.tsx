import { Loader2 } from "lucide-react";
import { useState, type ReactNode } from "react";
import { useLang, useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { clearOAuthIntent, signInWithGoogle, type OAuthIntent } from "@/lib/oauth";
import { useMiniApp } from "@/lib/tma";

/** «Войти через Google» with an «или» divider below it. */
export function GoogleButton({
  label,
  mode,
  redirect,
  note,
  className,
}: {
  label: string;
  mode?: OAuthIntent["mode"];
  redirect?: string | undefined;
  note?: ReactNode;
  className?: string;
}) {
  const dict = useT();
  const lang = useLang();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Google refuses to sign people in inside another app's window, Telegram's
  // included (docs/telegram-mini-app.md): there the button would only fail.
  const inTelegram = useMiniApp().active;

  const onClick = async () => {
    setError(null);
    setPending(true);
    const result = await signInWithGoogle({ ...(mode ? { mode } : {}), redirect, lang });
    // Redirected: the browser is on its way to Google.
    if (result.status === "redirected") return;
    setPending(false);
    if (result.status === "signed_in") {
      // Popup (Lovable preview): the page's own «already signed in» effect
      // takes the user on, as after an email sign-in.
      clearOAuthIntent();
    } else {
      setError(
        result.status === "cancelled" ? dict.auth.google.cancelled : dict.auth.google.failed,
      );
    }
  };

  return (
    <div className={cn("flex flex-col gap-5", className)}>
      <div className={cn("flex flex-col gap-2", inTelegram && "hidden")}>
        <button
          type="button"
          onClick={() => void onClick()}
          disabled={pending}
          className="inline-flex h-12 w-full items-center justify-center gap-3 rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:cursor-not-allowed disabled:opacity-60"
        >
          {pending ? <Loader2 className="h-5 w-5 animate-spin" /> : <GoogleLogo />}
          {label}
        </button>
        {error ? (
          <p role="alert" className="text-[14px] text-destructive">
            {error}
          </p>
        ) : null}
        {note ? <p className="text-[13px] leading-relaxed text-muted-foreground">{note}</p> : null}
      </div>
      <div className="flex items-center gap-3 text-[14px] text-muted-foreground" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />
        {dict.auth.google.or}
        <span className="h-px flex-1 bg-border" />
      </div>
    </div>
  );
}

function GoogleLogo() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true">
      <path
        fill="#FFC107"
        d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"
      />
      <path
        fill="#FF3D00"
        d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"
      />
      <path
        fill="#4CAF50"
        d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"
      />
      <path
        fill="#1976D2"
        d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"
      />
    </svg>
  );
}
