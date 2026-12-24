import { Check, Copy, ExternalLink, Loader2, RefreshCw } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { AdminPageHeader } from "@/components/admin/AdminUi";
import { TelegramSetupCard } from "@/components/admin/TelegramSetupCard";
import { WhatsAppLogo } from "@/components/auth/WhatsAppSignIn";
import staffTexts from "@/i18n/staffTexts";
import { cn } from "@/lib/utils";
import { useWhatsAppHealth, WHATSAPP_LOGIN_ENABLED } from "@/lib/whatsapp";

const t = staffTexts.admin.whatsapp;

/** Where Meta sends the messages people write to us (whatsapp-auth/webhook). */
const WEBHOOK_URL = `${String(import.meta.env["VITE_SUPABASE_URL"] ?? "")}/functions/v1/whatsapp-auth/webhook`;

/** The admin's ticks, in this browser only: a reminder, not a record. */
const STORE_KEY = "tourricon:admin:whatsapp-steps";

function readDone(): number[] {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((n): n is number => typeof n === "number") : [];
  } catch {
    return [];
  }
}

function writeDone(done: number[]) {
  try {
    window.localStorage.setItem(STORE_KEY, JSON.stringify(done));
  } catch {
    // Private mode or blocked storage: the ticks simply are not kept.
  }
}

/**
 * /admin/whatsapp (docs/whatsapp.md): what to set up by hand at Meta and in
 * Supabase for the WhatsApp login, step by step — the free login by a message
 * first, the paid codes last and optional — and the live status: the
 * function, the secrets of each way in (whatsapp-auth/health, nothing is
 * sent) and whether the site's button is still the «in development» stub.
 */
export function WhatsAppSetupPage() {
  const [done, setDone] = useState<number[]>([]);
  // Read after mount: the server render and the first client render agree.
  useEffect(() => setDone(readDone()), []);

  const toggle = (i: number) =>
    setDone((list) => {
      const next = list.includes(i) ? list.filter((n) => n !== i) : [...list, i];
      writeDone(next);
      return next;
    });

  return (
    <div className="max-w-3xl">
      <AdminPageHeader title={t.title} />
      <p className="mb-5 text-[14px] leading-relaxed text-muted-foreground">{t.hint}</p>

      <StatusCard />

      {/* The Telegram bot (docs/telegram.md): the other messenger, on the same page. */}
      <div className="mt-4">
        <TelegramSetupCard />
      </div>

      <div className="mb-3 mt-8 flex flex-wrap items-baseline justify-between gap-2">
        <p className="text-[14px] font-semibold text-foreground" data-testid="whatsapp-progress">
          {t.progress
            .replace("{done}", String(done.length))
            .replace("{total}", String(t.steps.length))}
        </p>
        <p className="text-[12px] text-muted-foreground">{t.progressNote}</p>
      </div>

      <ol className="flex flex-col gap-3">
        {t.steps.map((step, i) => {
          const checked = done.includes(i);
          return (
            <li
              key={step.title}
              data-testid="whatsapp-step"
              className={cn(
                "rounded-[16px] border bg-card p-5 shadow-[var(--shadow-card)] transition-colors duration-150",
                checked ? "border-success/40" : "border-border",
              )}
            >
              <div className="flex items-start gap-3">
                <span
                  aria-hidden
                  className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[14px] font-bold tabular-nums",
                    checked ? "bg-success text-white" : "bg-secondary text-primary",
                  )}
                >
                  {checked ? <Check className="h-4 w-4" /> : i + 1}
                </span>
                <div className="min-w-0 flex-1">
                  <h2 className="text-[17px] font-bold leading-snug text-foreground">
                    {step.title}
                  </h2>
                  <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-[14px] leading-relaxed text-foreground marker:text-muted-foreground">
                    {step.items.map((item) => (
                      <li key={item}>{item}</li>
                    ))}
                  </ul>
                  {step.copy.length || step.links.length ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {step.copy.map((value) => (
                        <CopyChip key={value} value={value.replace("{webhook}", WEBHOOK_URL)} />
                      ))}
                      {step.links.map((link) => (
                        <a
                          key={link.href}
                          href={link.href}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex h-11 lg:h-9 items-center gap-1.5 rounded-[10px] border border-border bg-card px-3 text-[13px] font-semibold text-primary transition-colors duration-150 hover:bg-secondary"
                        >
                          {link.label}
                          <ExternalLink className="h-3.5 w-3.5" />
                        </a>
                      ))}
                    </div>
                  ) : null}
                  <label className="mt-3 inline-flex cursor-pointer items-center gap-2 text-[13px] font-semibold text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggle(i)}
                      className="h-4 w-4 accent-success"
                    />
                    {t.done}
                  </label>
                </div>
              </div>
            </li>
          );
        })}
      </ol>

      <section className="mt-8 rounded-[16px] border border-border bg-card p-5">
        <h2 className="text-[17px] font-bold text-foreground">{t.limitsTitle}</h2>
        <ul className="mt-2 flex list-disc flex-col gap-1.5 pl-5 text-[14px] leading-relaxed text-foreground marker:text-muted-foreground">
          {t.limits.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </section>
    </div>
  );
}

function StatusCard() {
  const s = t.status;
  const health = useWhatsAppHealth();
  const checking = health.isFetching;
  const h = health.data;
  return (
    <section
      className="rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]"
      data-testid="whatsapp-status"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[17px] font-bold text-foreground">
          <WhatsAppLogo />
          {s.title}
        </h2>
        <button
          type="button"
          onClick={() => void health.refetch()}
          disabled={checking}
          className="inline-flex h-11 lg:h-10 items-center gap-2 rounded-[10px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary disabled:opacity-60"
        >
          {checking ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <RefreshCw className="h-4 w-4" />
          )}
          {checking ? s.checking : s.check}
        </button>
      </div>
      <dl className="mt-4 flex flex-col gap-2.5 text-[14px]">
        <StatusRow label={s.function} pending={!h} ok={!!h?.deployed && h.current}>
          {!h?.deployed ? s.functionMissing : h.current ? s.functionOk : s.functionOld}
        </StatusRow>
        <StatusRow label={s.message} pending={!h} ok={!!h?.messageLogin}>
          {h?.messageLogin ? s.secretsOk : s.messageMissing}
        </StatusRow>
        <StatusRow label={s.code} pending={!h} ok={!!h?.codeLogin} neutral={!h?.codeLogin}>
          {h?.codeLogin ? s.secretsOk : s.codeMissing}
        </StatusRow>
        <StatusRow label={s.button} ok={WHATSAPP_LOGIN_ENABLED} neutral={!WHATSAPP_LOGIN_ENABLED}>
          {WHATSAPP_LOGIN_ENABLED ? s.buttonOn : s.buttonSoon}
        </StatusRow>
      </dl>
      <p className="mt-3 text-[12px] text-muted-foreground">{s.note}</p>
    </section>
  );
}

function StatusRow({
  label,
  ok,
  pending = false,
  neutral = false,
  children,
}: {
  label: string;
  ok: boolean;
  pending?: boolean;
  neutral?: boolean;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
      <dt className="text-muted-foreground">{label}</dt>
      <dd>
        {pending ? (
          <Loader2 className="inline h-4 w-4 animate-spin text-muted-foreground" />
        ) : (
          <span
            className={cn(
              "inline-flex rounded-full px-2.5 py-0.5 text-[13px] font-semibold",
              neutral
                ? "bg-secondary text-muted-foreground"
                : ok
                  ? "bg-success/12 text-success"
                  : "bg-destructive/10 text-destructive",
            )}
          >
            {children}
          </span>
        )}
      </dd>
    </div>
  );
}

/** A value to paste somewhere else (a secret's name, the template's name). */
function CopyChip({ value }: { value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1500);
    } catch {
      // No clipboard (an insecure page): the value is right there to select.
    }
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      title={copied ? t.copied : t.copy}
      aria-label={`${t.copy}: ${value}`}
      // A long address or a migration's name wraps on a phone instead of sticking out.
      className="inline-flex min-h-11 max-w-full items-center gap-1.5 rounded-[10px] border border-border bg-secondary px-3 py-1.5 text-left font-mono text-[13px] font-medium text-foreground transition-colors duration-150 hover:bg-secondary/70 lg:min-h-9"
    >
      <span className="min-w-0 break-all">{value}</span>
      {copied ? (
        <Check className="h-3.5 w-3.5 shrink-0 text-success" />
      ) : (
        <Copy className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
      )}
    </button>
  );
}
