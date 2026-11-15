import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { authErrorMessage } from "@/components/auth/AuthForm";
import { useLang, useT } from "@/i18n";
import { resendConfirmation } from "@/lib/auth";
import { cn } from "@/lib/utils";

const COOLDOWN_SECONDS = 60;

/** Resends the sign-up confirmation email, with a cooldown between attempts. */
export function ResendConfirmationButton({
  email,
  label,
  sentLabel,
  initialCooldown = 0,
  className,
}: {
  email: string;
  label?: string;
  sentLabel?: string;
  initialCooldown?: number;
  className?: string;
}) {
  const dict = useT();
  const lang = useLang();
  const resendLabel = label ?? dict.auth.checkEmail.resend;
  const resentLabel = sentLabel ?? dict.auth.checkEmail.resent;
  const [cooldown, setCooldown] = useState(initialCooldown);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  const onClick = async () => {
    setLoading(true);
    setMessage(null);
    const { error } = await resendConfirmation(email, lang);
    setLoading(false);
    if (error) {
      setMessage({ tone: "error", text: authErrorMessage(error, dict) });
      return;
    }
    setMessage({ tone: "ok", text: resentLabel });
    setCooldown(COOLDOWN_SECONDS);
  };

  const disabled = loading || cooldown > 0 || !email;

  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1">
      <button
        type="button"
        onClick={onClick}
        disabled={disabled}
        className={cn(
          "inline-flex items-center gap-2 font-semibold text-primary transition-colors duration-150 hover:text-primary/80 disabled:cursor-not-allowed disabled:text-muted-foreground",
          className,
        )}
      >
        {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {cooldown > 0
          ? dict.auth.checkEmail.resendIn.replace("{seconds}", String(cooldown))
          : resendLabel}
      </button>
      {message ? (
        <span role="status" className={message.tone === "ok" ? "text-success" : "text-destructive"}>
          {message.text}
        </span>
      ) : null}
    </span>
  );
}
