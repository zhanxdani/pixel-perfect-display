import { useNavigate } from "@tanstack/react-router";
import { Check, Copy, ExternalLink, Loader2, MessageCircle } from "lucide-react";
import { REGEXP_ONLY_DIGITS } from "input-otp";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Field, FormAlert, TextInput } from "@/components/auth/AuthForm";
import { InputOTP, InputOTPGroup, InputOTPSlot } from "@/components/ui/input-otp";
import { accountPath } from "@/components/account/paths";
import { useOwnPart } from "@/hooks/use-page-part";
import { useLang, useT, type Dict } from "@/i18n";
import { cabinetPath, isProfileComplete, useAuth } from "@/lib/auth";
import { cn } from "@/lib/utils";
import {
  finishWhatsApp,
  forgetWhatsAppRequest,
  pollWhatsAppMessage,
  startWhatsApp,
  startWhatsAppMessage,
  storedWhatsAppRequest,
  verifyWhatsApp,
  WHATSAPP_LOGIN_ENABLED,
  type WhatsAppIntentMode,
  type WhatsAppMessageRequest,
  type WhatsAppVerify,
} from "@/lib/whatsapp";

/** WhatsApp's green, darkened for white text (4.6:1). */
const WA_GREEN = "#128C7E";

// The QR code (uqr) is loaded only for the desktop view.
const loadQrCode = () => import("@/components/QrCode").then((m) => m.QrCode);

/**
 * «Войти через WhatsApp» (docs/whatsapp.md): the same size and look as the
 * Google and Telegram buttons; a tap opens the steps right here. Opens by
 * itself when this tab is still waiting on a message (the way back from the
 * WhatsApp app, a reload). `onSigningIn` is called just before the session
 * appears: the page stops its own «signed in → go» redirect, this component
 * decides where to go (the profile form first for a new account). While the
 * login is off (WHATSAPP_LOGIN_ENABLED), the same button says it is coming.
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
  useEffect(() => {
    const stored = storedWhatsAppRequest();
    if (stored && !stored.link) setOpen(true);
  }, []);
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

type Step =
  | { kind: "message"; request: WhatsAppMessageRequest | null; codeLogin: boolean }
  | { kind: "phone" }
  | { kind: "code"; id: string; phone: string; resendAt: number };

/** The message step: waiting for the message, the code is too old, or something went wrong. */
type Waiting = "starting" | "waiting" | "expired" | "failed";

/**
 * The message first (the person sends us a one-time code from their own
 * WhatsApp), the number and a code as the fallback. `link`: the signed-in
 * person adds WhatsApp to their account (`onLinked`); otherwise it signs in,
 * and a new WhatsApp makes an account.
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
  const [step, setStep] = useState<Step>({ kind: "message", request: null, codeLogin: false });
  const [waiting, setWaiting] = useState<Waiting>("starting");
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

  // The clock for the countdowns.
  useEffect(() => {
    if (step.kind === "phone") return;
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

  /** The outcome of a code or a message: the session, the link, or an error. */
  const finish = useCallback(
    async (r: WhatsAppVerify) => {
      if (r.status === "error") {
        setBusy(false);
        setError(errorText(r.code, t, { attemptsLeft: r.attemptsLeft }));
        return false;
      }
      if (r.status === "linked") {
        setBusy(false);
        onLinked?.();
        return true;
      }
      // The page holds its own redirect while the session appears.
      onSigningIn?.(true);
      const ok = await finishWhatsApp(r.tokenHash);
      if (!ok) {
        onSigningIn?.(false);
        setBusy(false);
        setError(t.errors.expired);
        return false;
      }
      setSignedIn({ role: r.role, ...(r.next ? { next: r.next } : {}) });
      return true;
    },
    [onLinked, onSigningIn, t],
  );

  /* ---------------- the message ---------------- */

  const startMessage = useCallback(async () => {
    setError(null);
    setWaiting("starting");
    const r = await startWhatsAppMessage({ link, ...(mode ? { mode } : {}), redirect, lang });
    if (r.status === "error") {
      if (r.code === "not_configured" && r.codeLogin) {
        // No message login yet: straight to the number and the code.
        setStep({ kind: "phone" });
        return;
      }
      setStep({ kind: "message", request: null, codeLogin: r.codeLogin });
      setWaiting("failed");
      setError(errorText(r.code, t, {}));
      return;
    }
    setStep({ kind: "message", request: r.request, codeLogin: r.codeLogin });
    setWaiting("waiting");
    setNow(Date.now());
  }, [link, mode, redirect, lang, t]);

  // On open: the request this tab already waits on, or a new one.
  const started = useRef(false);
  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const stored = storedWhatsAppRequest();
    if (stored && stored.link === link) {
      setStep({ kind: "message", request: stored, codeLogin: true });
      setWaiting("waiting");
      return;
    }
    void startMessage();
  }, [link, startMessage]);

  // Polling: every 2 s while the tab is visible, at once when the person
  // comes back from WhatsApp (the tab shown again, the window focused).
  const request = step.kind === "message" ? step.request : null;
  useEffect(() => {
    if (!request || waiting !== "waiting") return;
    let stopped = false;
    let inFlight = false;
    const tick = async () => {
      if (stopped || inFlight || document.hidden) return;
      if (Date.now() > request.expiresAt) {
        stopped = true;
        forgetWhatsAppRequest();
        setWaiting("expired");
        return;
      }
      inFlight = true;
      const r = await pollWhatsAppMessage(request);
      inFlight = false;
      if (stopped || r.status === "pending") return;
      stopped = true;
      forgetWhatsAppRequest();
      if (r.status === "error") {
        setWaiting(r.code === "expired" ? "expired" : "failed");
        if (r.code !== "expired") setError(errorText(r.code, t, {}));
        return;
      }
      setBusy(true);
      if (!(await finish(r))) setWaiting("failed");
    };
    const timer = window.setInterval(() => void tick(), 2000);
    const wake = () => void tick();
    document.addEventListener("visibilitychange", wake);
    window.addEventListener("focus", wake);
    void tick();
    return () => {
      stopped = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", wake);
      window.removeEventListener("focus", wake);
    };
  }, [request, waiting, finish, t]);

  const cancel = () => {
    forgetWhatsAppRequest();
    onCancel?.();
  };

  /* ---------------- the number and the code ---------------- */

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
    const ok = await finish(r);
    if (!ok && r.status === "error") {
      // A refused code is cleared: the cells wait for a fresh one (and the
      // sixth digit of the next one sends it again).
      setCode("");
      codeInput.current?.focus();
    }
  };

  if (signedIn || (busy && step.kind === "message")) {
    return (
      <p className="flex items-center gap-2 text-[15px] text-muted-foreground" role="status">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t.signingIn}
      </p>
    );
  }

  if (step.kind === "message") {
    return (
      <MessageStep
        link={link}
        request={step.request}
        waiting={waiting}
        error={error}
        now={now}
        t={t}
        onRestart={() => void startMessage()}
        onFallback={
          step.codeLogin
            ? () => {
                forgetWhatsAppRequest();
                setError(null);
                setStep({ kind: "phone" });
              }
            : undefined
        }
        onCancel={onCancel ? cancel : undefined}
      />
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
              onClick={cancel}
              className="inline-flex h-11 items-center rounded-[12px] px-4 text-[15px] font-semibold text-muted-foreground hover:bg-secondary"
            >
              {t.cancel}
            </button>
          ) : null}
        </div>
        <button
          type="button"
          onClick={() => {
            setError(null);
            void startMessage();
          }}
          className="w-fit text-[14px] font-semibold text-muted-foreground hover:text-foreground"
        >
          {t.message.back}
        </button>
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

/** On a computer: the code for the phone's camera, and WhatsApp Web. */
function DesktopWays({ waLink, m }: { waLink: string; m: Dict["auth"]["whatsapp"]["message"] }) {
  const { Part: QrCode, failed } = useOwnPart(loadQrCode);
  return (
    <div className="flex items-start gap-4">
      {QrCode ? (
        <QrCode value={waLink} label={m.qrLabel} size={152} testId="whatsapp-qr" />
      ) : failed ? null : (
        <div className="h-[152px] w-[152px] shrink-0 rounded-[12px] bg-secondary" />
      )}
      <div className="flex min-w-0 flex-1 flex-col gap-2">
        {failed ? null : <p className="text-[15px] text-foreground">{m.scan}</p>}
        <a
          href={waLink}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex w-fit items-center gap-1.5 text-[14px] font-semibold text-primary hover:underline"
        >
          {m.openWeb}
          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
        </a>
      </div>
    </div>
  );
}

/** A phone or a tablet: a coarse pointer, or a narrow screen. The desktop gets the QR code. */
function useDesktop() {
  const [desktop, setDesktop] = useState(false);
  useEffect(() => {
    const coarse = window.matchMedia("(pointer: coarse)").matches;
    setDesktop(!coarse && window.innerWidth >= 768);
  }, []);
  return desktop;
}

/**
 * «Откройте WhatsApp и отправьте сообщение»: the button (a phone) or the QR
 * code (a desktop), the code to copy, the countdown, the way to the fallback.
 */
function MessageStep({
  link,
  request,
  waiting,
  error,
  now,
  t,
  onRestart,
  onFallback,
  onCancel,
}: {
  link: boolean;
  request: WhatsAppMessageRequest | null;
  waiting: Waiting;
  error: string | null;
  now: number;
  t: Dict["auth"]["whatsapp"];
  onRestart: () => void;
  onFallback: (() => void) | undefined;
  onCancel: (() => void) | undefined;
}) {
  const desktop = useDesktop();
  const m = t.message;
  const [copied, setCopied] = useState(false);
  const left = request ? Math.max(0, Math.ceil((request.expiresAt - now) / 1000)) : 0;
  const copy = async () => {
    if (!request) return;
    try {
      await navigator.clipboard.writeText(request.text || request.code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard (an old browser): the code is selectable anyway.
    }
  };

  return (
    <div className="flex flex-col gap-4" data-testid="whatsapp-message">
      <p className="text-[15px] font-semibold text-foreground">{link ? m.titleLink : m.title}</p>
      {error ? <FormAlert>{error}</FormAlert> : null}

      {waiting === "starting" ? (
        <p className="flex items-center gap-2 text-[15px] text-muted-foreground" role="status">
          <Loader2 className="h-4 w-4 animate-spin" />
          {m.preparing}
        </p>
      ) : null}

      {request && (waiting === "waiting" || waiting === "expired") ? (
        <div className="flex flex-col gap-3">
          {desktop ? (
            <DesktopWays waLink={request.waLink} m={m} />
          ) : (
            <>
              <a
                href={request.waLink}
                onClick={(e) => {
                  // Inside Telegram the link has already gone outside the app
                  // (TelegramMiniApp): this page must not leave for wa.me.
                  if (e.defaultPrevented) return;
                  // The same tab: the app takes over, this page keeps waiting.
                  e.preventDefault();
                  window.location.href = request.waLink;
                }}
                className="inline-flex h-12 w-full items-center justify-center gap-3 rounded-[12px] px-5 text-[16px] font-semibold text-white transition-opacity duration-150 hover:opacity-90"
                style={{ backgroundColor: WA_GREEN }}
                data-testid="whatsapp-open"
              >
                <MessageCircle className="h-5 w-5" strokeWidth={2.5} aria-hidden />
                {m.openApp}
              </a>
              <p className="text-[14px] text-muted-foreground">{m.sendThis}</p>
            </>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[14px] text-muted-foreground">{m.codeLabel}</span>
            <code
              className="select-all whitespace-nowrap rounded-[8px] bg-secondary px-2.5 py-1 font-mono text-[18px] font-semibold tracking-[0.08em] text-foreground"
              data-testid="whatsapp-message-code"
            >
              {request.code}
            </code>
            <button
              type="button"
              onClick={() => void copy()}
              aria-label={copied ? m.copied : m.copy}
              title={copied ? m.copied : m.copy}
              className="inline-flex h-9 w-9 items-center justify-center rounded-[8px] text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
            >
              {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            </button>
            {copied ? <span className="text-[13px] text-muted-foreground">{m.copied}</span> : null}
          </div>
          {waiting === "waiting" ? (
            <p className="flex items-center gap-2 text-[14px] text-muted-foreground" role="status">
              <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              <span>
                {m.waiting} · {m.expiresIn.replace("{t}", formatLeft(left))}
              </span>
            </p>
          ) : null}
        </div>
      ) : null}

      {waiting === "expired" ? (
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-[15px] text-foreground" role="status">
            {m.expired}
          </span>
          <button
            type="button"
            onClick={onRestart}
            className="inline-flex h-10 items-center rounded-[12px] px-4 text-[15px] font-semibold text-white"
            style={{ backgroundColor: WA_GREEN }}
          >
            {m.newCode}
          </button>
        </div>
      ) : null}
      {waiting === "failed" ? (
        <button
          type="button"
          onClick={onRestart}
          className="inline-flex h-10 w-fit items-center rounded-[12px] px-4 text-[15px] font-semibold text-white"
          style={{ backgroundColor: WA_GREEN }}
        >
          {m.newCode}
        </button>
      ) : null}

      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[14px]">
        {onFallback ? (
          <button
            type="button"
            onClick={onFallback}
            className="font-semibold text-primary hover:underline"
          >
            {m.fallback}
          </button>
        ) : null}
        {onCancel ? (
          <button
            type="button"
            onClick={onCancel}
            className="font-semibold text-muted-foreground hover:text-foreground"
          >
            {t.cancel}
          </button>
        ) : null}
      </div>
    </div>
  );
}

/** 9:58 */
function formatLeft(seconds: number) {
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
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
