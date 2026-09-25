import { Loader2 } from "lucide-react";
import { useEffect, useState } from "react";
import { authErrorMessage } from "@/components/auth/AuthForm";
import ru from "@/i18n/ru";
import { resendConfirmation } from "@/lib/auth";
import { cn } from "@/lib/utils";

const COOLDOWN_SECONDS = 60;

/** Resends the sign-up confirmation email, with a cooldown between attempts. */
export function ResendConfirmationButton({
  email,
  label = ru.auth.checkEmail.resend,
  sentLabel = ru.auth.checkEmail.resent,
  initialCooldown = 0,
  className,
}: {
  email: string;
  label?: string;
  sentLabel?: string;
  initialCooldown?: number;
  className?: string;
}) {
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
    const { error } = await resendConfirmation(email);
    setLoading(false);
    if (error) {
      setMessage({ tone: "error", text: authErrorMessage(error) });
      return;
    }
    setMessage({ tone: "ok", text: sentLabel });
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
        {cooldown > 0 ? ru.auth.checkEmail.resendIn.replace("{seconds}", String(cooldown)) : label}
      </button>
      {message ? (
        <span role="status" className={message.tone === "ok" ? "text-success" : "text-destructive"}>
          {message.text}
        </span>
      ) : null}
    </span>
  );
}
