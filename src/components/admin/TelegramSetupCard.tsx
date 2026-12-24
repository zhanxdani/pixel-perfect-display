import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, Send } from "lucide-react";
import { useState } from "react";
import { TelegramLogo } from "@/components/auth/TelegramButton";
import { supabase } from "@/integrations/supabase/client";
import staffTexts from "@/i18n/staffTexts";

const t = staffTexts.admin.overview.telegram;

/**
 * «Telegram-бот» on the admin's overview (docs/telegram.md): the bot the site
 * links to, and «Настроить бота» — telegram-webhook/setup under the admin's
 * session: getMe, the webhook with its secret, the command lists.
 */
export function TelegramSetupCard() {
  const qc = useQueryClient();
  const bot = useQuery({
    queryKey: ["admin", "telegram-bot"],
    queryFn: async () => {
      const { data, error } = await supabase.rpc("telegram_bot_username");
      if (error) throw error;
      return (data as string | null) ?? null;
    },
  });
  const [pending, setPending] = useState(false);
  const [result, setResult] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const setup = async () => {
    setPending(true);
    setResult(null);
    const { data, error } = await supabase.functions.invoke<{
      bot?: string;
      webhook?: boolean;
      webhook_error?: string;
      commands?: boolean;
      error?: string;
    }>("telegram-webhook/setup", { body: {} });
    setPending(false);
    if (error || !data?.bot) {
      const code = data?.error ?? (error ? "failed" : "unknown");
      setResult({ tone: "error", text: code === "not_configured" ? t.notConfigured : t.failed });
      return;
    }
    setResult({
      tone: data.webhook ? "success" : "error",
      text: data.webhook
        ? t.done.replace("{bot}", data.bot)
        : `${t.webhookFailed}${data.webhook_error ? ` Telegram: ${data.webhook_error}` : ""}`,
    });
    void qc.invalidateQueries({ queryKey: ["admin", "telegram-bot"] });
  };

  return (
    <section className="rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] md:col-span-2 xl:col-span-6">
      <h2 className="flex items-center gap-2 text-[17px] font-bold text-foreground">
        <TelegramLogo />
        {t.title}
      </h2>
      <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[15px] text-muted-foreground">
          {bot.isPending ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : bot.data ? (
            <>
              {t.bot}:{" "}
              <a
                href={`https://t.me/${bot.data}`}
                target="_blank"
                rel="noreferrer"
                className="font-semibold text-primary hover:underline"
              >
                @{bot.data}
              </a>
            </>
          ) : (
            t.noBot
          )}
        </p>
        <button
          type="button"
          onClick={() => void setup()}
          disabled={pending}
          className="inline-flex h-11 items-center justify-center gap-2 rounded-[12px] bg-primary px-4 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-60"
        >
          {pending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
          {bot.data ? t.setupAgain : t.setup}
        </button>
      </div>
      {result ? (
        <p
          role="alert"
          className={`mt-3 text-[14px] ${result.tone === "success" ? "text-success" : "text-destructive"}`}
        >
          {result.text}
        </p>
      ) : null}
      <p className="mt-3 text-[13px] text-muted-foreground">{t.hint}</p>
    </section>
  );
}
