import { useNavigate } from "@tanstack/react-router";
import { Loader2, MessageCircle } from "lucide-react";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { Field, FormAlert, TextInput } from "@/components/auth/AuthForm";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { accountPath } from "@/components/account/paths";
import { useLang, useT, type Dict } from "@/i18n";
import { cabinetPath, isProfileComplete, useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import {
  finishWhatsApp,
  startWhatsApp,
  verifyWhatsApp,
  WHATSAPP_LOGIN_ENABLED,
  type WhatsAppIntentMode,
} from "@/lib/whatsapp";

/** WhatsApp's green, darkened for white text (4.6:1). */
const WA_GREEN = "#128C7E";

/**
 * «Войти через WhatsApp» (docs/whatsapp.md): the same size and look as the
 * Google and Telegram buttons; a tap opens the number and the code right here.
 * `onSigningIn` is called just before the session appears: the page stops its
 * own «signed in → go» redirect, this component decides where to go (the
 * profile form first for a new account). While the login is off
 * (WHATSAPP_LOGIN_ENABLED), the same button says it is coming.
 */
export function WhatsAppButton(props: {
  label: string;
  mode?: WhatsAppIntentMode;
  redirect?: string | undefined;
  className?: string;
  onSigningIn?: (on: boolean) => void;
}) {
  return WHATSAPP_LOGIN_ENABLED ? (
    <WhatsAppLoginButton {...props} />
  ) : (
    <WhatsAppSoonButton label={props.label} className={props.className} />
  );
}

/** «В разработке»: a tap shows that WhatsApp is coming in the mobile app; nothing is sent. */
function WhatsAppSoonButton({
  label,
  className,
}: {
  label: string;
  className?: string | undefined;
}) {
  const t = useT().auth.whatsapp;
  const [open, setOpen] = useState(false);
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-controls="whatsapp-soon"
        className="relative inline-flex h-12 w-full items-center justify-center gap-3 rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
      >
        <WhatsAppLogo />
        {label}
        {/* On the top border: the label stays as wide as on the other buttons. */}
        <span className="absolute -top-2.5 right-3 rounded-full border border-border bg-card px-2 py-0.5 text-[11px] font-semibold leading-none text-muted-foreground">
          {t.soonBadge}
        </span>
      </button>
      {open ? (
        <p
          id="whatsapp-soon"
          role="status"
          data-testid="whatsapp-soon"
          className="rounded-[12px] bg-secondary px-4 py-3 text-[14px] leading-snug text-foreground"
        >
          {t.soon}
        </p>
      ) : null}
    </div>
  );
}

/** A small «Скоро» pill next to a WhatsApp label. */
export function SoonBadge({ children }: { children: string }) {
  return (
    <span className="rounded-full bg-secondary px-2 py-0.5 text-[12px] font-semibold text-muted-foreground">
      {children}
    </span>
  );
}

function WhatsAppLoginButton({
  label,
  mode,
  redirect,
  className,
  onSigningIn,
}: {
  label: string;
  mode?: WhatsAppIntentMode;
  redirect?: string | undefined;
  className?: string;
  onSigningIn?: (on: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className={cn("flex flex-col gap-3", className)}>
      {open ? (
        <div className="rounded-[12px] border border-border bg-card p-4">
          <WhatsAppFlow
            mode={mode}
            redirect={redirect}
            onSigningIn={onSigningIn}
            onCancel={() => setOpen(false)}
          />
        </div>
      ) : (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex h-12 w-full items-center justify-center gap-3 rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
        >
          <WhatsAppLogo />
          {label}
        </button>
      )}
    </div>
  );
}

/** A green round mark with a speech bubble: WhatsApp, without its trademark drawing. */
export function WhatsAppLogo({ className = "h-5 w-5" }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("inline-flex shrink-0 items-center justify-center rounded-full", className)}
      style={{ backgroundColor: WA_GREEN }}
    >
      <MessageCircle className="h-[62%] w-[62%] text-white" strokeWidth={2.5} />
    </span>
  );
}

type Step = { kind: "phone" } | { kind: "code"; id: string; phone: string; resendAt: number };

/**
 * The number, then the code. `link`: the signed-in person adds the number to
 * their account (`onLinked`); otherwise it signs in, and a new number makes an
 * account.
 */
export function WhatsAppFlow({
  link = false,
  mode,
  redirect,
  onSigningIn,
  onLinked,
  onCancel,
}: {
  link?: boolean;
  mode?: WhatsAppIntentMode | undefined;
  redirect?: string | undefined;
  onSigningIn?: ((on: boolean) => void) | undefined;
  onLinked?: (() => void) | undefined;
  onCancel?: (() => void) | undefined;
}) {
  const dict = useT();
  const lang = useLang();
  const t = dict.auth.whatsapp;
  const navigate = useNavigate();
  const { user, profile, loading } = useAuth();
  const [step, setStep] = useState<Step>({ kind: "phone" });
  const [phone, setPhone] = useState("+996 ");
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [signedIn, setSignedIn] = useState<{ role: WhatsAppIntentMode; next?: string } | null>(
    null,
  );
  const went = useRef(false);
  const codeInput = useRef<HTMLInputElement>(null);

  // The resend countdown.
  useEffect(() => {
    if (step.kind !== "code") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [step.kind]);
  useEffect(() => {
    if (step.kind === "code") codeInput.current?.focus();
  }, [step]);

  // Signed in: where to — the profile form for a new account, as after Telegram.
  useEffect(() => {
    if (!signedIn || went.current || loading || !user || !profile) return;
    went.current = true;
    const after =
      signedIn.role === "organizer" && !profile.organizer_id
        ? "/organizer/onboarding"
        : (signedIn.next ?? cabinetPath(profile, lang));
    if (!isProfileComplete(profile)) {
      void navigate({ to: accountPath(lang, "complete"), search: { next: after }, replace: true });
      return;
    }
    void navigate({ href: after, replace: true });
  }, [signedIn, loading, user, profile, navigate, lang]);

  const send = async () => {
    setError(null);
    setBusy(true);
    const r = await startWhatsApp({
      phone,
      link,
      ...(mode ? { mode } : {}),
      redirect,
      lang,
    });
    setBusy(false);
    if (r.status === "error") {
      setError(errorText(r.code, t, { retryIn: r.retryIn }));
      return;
    }
    setCode("");
    setStep({ kind: "code", id: r.id, phone: r.phone, resendAt: Date.now() + r.resendIn * 1000 });
    setNow(Date.now());
  };

  const onPhone = (e: FormEvent) => {
    e.preventDefault();
    void send();
  };

  const onCode = (e: FormEvent) => {
    e.preventDefault();
    void submitCode(code);
  };

  // Also called by the code field itself on the sixth digit (typed, pasted or
  // filled in from the message), so there is one tap less on the way in.
  const submitCode = async (value: string) => {
    if (step.kind !== "code" || busy) return;
    const digits = value.replace(/\D/g, "");
    if (digits.length !== 6) {
      setError(t.errors.codeFormat);
      return;
    }
    setError(null);
    setBusy(true);
    const r = await verifyWhatsApp(step.id, digits);
    if (r.status === "error") {
      setBusy(false);
      setError(errorText(r.code, t, { attemptsLeft: r.attemptsLeft }));
      // A refused code is cleared: the cells wait for a fresh one (and the
      // sixth digit of the next one sends it again).
      setCode("");
      codeInput.current?.focus();
      return;
    }
    if (r.status === "linked") {
      setBusy(false);
      onLinked?.();
      return;
    }
    // The page holds its own redirect while the session appears.
    onSigningIn?.(true);
    const ok = await finishWhatsApp(r.tokenHash);
    if (!ok) {
      onSigningIn?.(false);
      setBusy(false);
      setError(t.errors.expired);
      return;
    }
    setSignedIn({ role: r.role, ...(r.next ? { next: r.next } : {}) });
  };

  if (signedIn) {
    return (
      <p className="flex items-center gap-2 text-[15px] text-muted-foreground" role="status">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t.signingIn}
      </p>
    );
  }

  if (step.kind === "phone") {
    return (
      <form
        onSubmit={onPhone}
        noValidate
        className="flex flex-col gap-4"
        data-testid="whatsapp-phone"
      >
        {error ? <FormAlert>{error}</FormAlert> : null}
        <Field id="wa-phone" label={t.phone} hint={t.phoneHint}>
          <TextInput
            id="wa-phone"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            placeholder={t.phonePlaceholder}
          />
        </Field>
        <div className="flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex h-11 flex-1 items-center justify-center gap-2 rounded-[12px] px-5 text-[15px] font-semibold text-white transition-opacity duration-150 hover:opacity-90 disabled:opacity-60"
            style={{ backgroundColor: WA_GREEN }}
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            {t.send}
          </button>
          {onCancel ? (
            <button
              type="button"
              onClick={onCancel}
              className="inline-flex h-11 items-center rounded-[12px] px-4 text-[15px] font-semibold text-muted-foreground hover:bg-secondary"
            >
              {t.cancel}
            </button>
          ) : null}
        </div>
      </form>
    );
  }

  const wait = Math.max(0, Math.ceil((step.resendAt - now) / 1000));
  return (
    <form
      onSubmit={(e) => void onCode(e)}
      noValidate
      className="flex flex-col gap-4"
      data-testid="whatsapp-code"
    >
      <p className="text-[15px] text-foreground">{t.sentTo.replace("{phone}", step.phone)}</p>
      {error ? <FormAlert>{error}</FormAlert> : null}
      <Field id="wa-code" label={t.code} hint={t.codeHint}>
        <InputOTP
          id="wa-code"
          ref={codeInput}
          maxLength={6}
          pattern={REGEXP_ONLY_DIGITS}
          inputMode="numeric"
          autoComplete="one-time-code"
          value={code}
          onChange={setCode}
          onComplete={(v: string) => void submitCode(v)}
          disabled={busy}
          containerClassName="w-full"
        >
          <InputOTPGroup className="w-full gap-2">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <InputOTPSlot
                key={i}
                index={i}
                className="h-12 min-w-0 flex-1 rounded-[12px] border border-input bg-card text-[20px] font-semibold text-foreground shadow-none first:rounded-l-[12px] last:rounded-r-[12px] data-[active=true]:border-primary"
              />
            ))}
          </InputOTPGroup>
        </InputOTP>
      </Field>
      <button
        type="submit"
        disabled={busy}
        className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] px-5 text-[15px] font-semibold text-white transition-opacity duration-150 hover:opacity-90 disabled:opacity-60"
        style={{ backgroundColor: WA_GREEN }}
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {link ? t.confirmLink : t.confirm}
      </button>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[14px]">
        {wait > 0 ? (
          <span className="text-muted-foreground">{t.resendIn.replace("{s}", String(wait))}</span>
        ) : (
          <button
            type="button"
            onClick={() => void send()}
            disabled={busy}
            className="font-semibold text-primary hover:underline disabled:opacity-60"
          >
            {t.resend}
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setError(null);
            setStep({ kind: "phone" });
          }}
          className="font-semibold text-muted-foreground hover:text-foreground"
        >
          {t.changePhone}
        </button>
      </div>
    </form>
  );
}

function errorText(
  code: string,
  t: Dict["auth"]["whatsapp"],
  extra: { retryIn?: number | undefined; attemptsLeft?: number | undefined },
): string {
  const e: Record<string, string> = t.errors;
  const text = e[code] ?? t.errors.generic;
  return text
    .replace("{s}", String(extra.retryIn ?? 60))
    .replace("{n}", String(extra.attemptsLeft ?? 0));
}
