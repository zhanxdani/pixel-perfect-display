import { Loader2, MessageCircle, Send, Shield, ShieldAlert, ShieldCheck } from "lucide-react";
import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { formatDate, useLang, useT } from "@/i18n";
import { useChatSafety } from "@/lib/chatReports";
import { chatWarnings, type ChatKind } from "@/lib/chatSafety";
import { cn } from "@/lib/utils";

/*
 * The messages and the composer of a chat (docs/booking-chat.md,
 * docs/friend-chat.md): the chat of a booking and the messages between
 * friends share it. Bubbles (mine on the right), the time, «Прочитано» under
 * my last message once the other side has read it; Enter sends, Shift+Enter is
 * a new line. Without `canWrite` the chat is read only. Safety
 * (docs/chat-safety.md): a pinned line on top, and under a risky message of
 * the other side the warnings its flags call for.
 *
 * The chat with the Tourricon team (docs/team-chat.md, kind «team») is
 * marked gold: the line on top is its own, the team's messages are gold
 * bubbles, nothing is flagged, and a pause from «Переписка» does not close it.
 *
 * `composerTools` draws a row above the input (the organizer's «Шаблоны»,
 * docs/booking-chat.md): it gets `insert`, which puts a text into the input
 * at the cursor — never sends it.
 */

export const CHAT_MAX = 2000;

export type ThreadMessage = {
  id: string;
  mine: boolean;
  body: string;
  created_at: string;
  /** What the database found risky in the other side's message (_chat_flags). */
  flags?: string[];
  /** The chat with the team: written by the team (a gold bubble). */
  team?: boolean;
  /** The team's own view: who of them wrote it. */
  author?: string | null;
};

export type ThreadLabels = {
  empty: string;
  placeholder: string;
  send: string;
  hint: string;
  read: string;
  closed: string;
  /** The line on top of the chat with the team. */
  line?: string;
};

export function ChatThread({
  kind,
  messages,
  otherReadAt,
  canWrite,
  sending,
  onSend,
  labels,
  composerTools,
}: {
  /** A booking's chat, the messages between friends or the chat with the team. */
  kind: ChatKind | "team";
  messages: ThreadMessage[];
  /** When the other side last read the chat. */
  otherReadAt: string | null;
  canWrite: boolean;
  sending: boolean;
  /** Sends the text; resolves when it is sent, rejects with the message to show. */
  onSend: (body: string) => Promise<void>;
  labels: ThreadLabels;
  /** A row above the input; `insert` puts a text into it at the cursor. */
  composerTools?: ((insert: (text: string) => void) => ReactNode) | undefined;
}) {
  const lang = useLang();
  const safety = useT().chatSafety;
  const team = kind === "team";
  // A moderator's decision (docs/chat-safety.md, шаг 2): no writing, or a warning.
  // Not in the chat with the team: that is where it is disputed.
  const safetyState = useChatSafety().data;
  const state = team ? undefined : safetyState;
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const count = messages.length;

  // The newest message in sight: on opening and when one arrives.
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const body = text.trim();
    if (!body || sending) return;
    setError(null);
    onSend(body).then(
      () => setText(""),
      (err: unknown) => setError(err instanceof Error ? err.message : String(err)),
    );
  };
  // In place of the selection (at the cursor), within the limit; the cursor after it.
  const insert = (piece: string) => {
    const el = input.current;
    const start = el?.selectionStart ?? text.length;
    const end = el?.selectionEnd ?? text.length;
    const before = text.slice(0, start);
    const after = text.slice(end);
    const next = (before + piece + after).slice(0, CHAT_MAX);
    const caret = Math.min(before.length + piece.length, next.length);
    setText(next);
    setError(null);
    requestAnimationFrame(() => {
      const box = input.current;
      if (!box) return;
      box.focus();
      box.setSelectionRange(caret, caret);
    });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  const lastMine = [...messages].reverse().find((m) => m.mine);
  const seen = !!lastMine && !!otherReadAt && otherReadAt >= lastMine.created_at;
  const time = (iso: string) =>
    formatDate(lang, new Date(iso), {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });

  return (
    <>
      {team ? (
        <p
          data-testid="chat-safety"
          className="flex items-start gap-2 border-b border-[var(--plan-border)] bg-[var(--plan-bg)] px-4 py-2 text-[12px] leading-snug text-[var(--plan-ink)]"
        >
          <Shield className="mt-px h-4 w-4 shrink-0 text-[var(--plan-accent)]" aria-hidden />
          {labels.line}
        </p>
      ) : (
        <p
          data-testid="chat-safety"
          className="flex items-start gap-2 border-b border-border bg-secondary/60 px-4 py-2 text-[12px] leading-snug text-muted-foreground"
        >
          <ShieldCheck className="mt-px h-4 w-4 shrink-0 text-success" aria-hidden />
          {safety.line[kind]}
        </p>
      )}
      <div ref={list} className="flex flex-1 flex-col gap-2 overflow-y-auto p-5" aria-live="polite">
        {count === 0 ? (
          <div className="m-auto flex max-w-[320px] flex-col items-center gap-3 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-primary">
              <MessageCircle className="h-6 w-6" aria-hidden />
            </span>
            <p className="text-[15px] text-muted-foreground">{labels.empty}</p>
          </div>
        ) : (
          messages.map((m) => {
            const warnings = m.mine || team ? [] : chatWarnings(m.flags, kind as ChatKind);
            return (
              <div
                key={m.id}
                className={cn(
                  "flex max-w-[85%] flex-col gap-1",
                  m.mine ? "self-end" : "self-start",
                )}
              >
                {m.author ? (
                  <p
                    className={cn(
                      "px-1 text-[12px] font-semibold text-muted-foreground",
                      m.mine && "text-right",
                    )}
                  >
                    {m.author}
                  </p>
                ) : null}
                <div
                  data-testid="chat-message"
                  data-mine={m.mine ? "true" : "false"}
                  data-team={m.team ? "true" : undefined}
                  className={cn(
                    "rounded-[16px] px-4 py-2.5",
                    m.mine ? "rounded-br-[6px]" : "rounded-bl-[6px]",
                    m.team
                      ? "border border-[var(--plan-border)] bg-[var(--plan-bg)] text-[var(--plan-ink)]"
                      : m.mine
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary text-foreground",
                  )}
                >
                  <p className="whitespace-pre-wrap break-words text-[15px] leading-snug">
                    {m.body}
                  </p>
                  <p
                    className={cn(
                      "mt-1 text-right text-[12px]",
                      m.team
                        ? "text-[var(--plan-ink)]/70"
                        : m.mine
                          ? "text-primary-foreground/75"
                          : "text-muted-foreground",
                    )}
                  >
                    {time(m.created_at)}
                  </p>
                </div>
                {warnings.length ? (
                  <div
                    role="note"
                    data-testid="chat-warning"
                    className="flex items-start gap-2 rounded-[12px] border border-warning/40 bg-warning/10 px-3 py-2 text-[13px] leading-snug text-foreground"
                  >
                    <ShieldAlert className="mt-px h-4 w-4 shrink-0 text-warning" aria-hidden />
                    <span className="flex flex-col gap-1">
                      <span className="sr-only">{safety.label}: </span>
                      {warnings.map((w) => (
                        <span key={w} data-warning={w}>
                          {safety.warn[w]}
                        </span>
                      ))}
                    </span>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
        {seen ? (
          <p data-testid="chat-seen" className="self-end text-[12px] text-muted-foreground">
            {labels.read}
          </p>
        ) : null}
      </div>

      {canWrite && state?.muted_until ? (
        <p
          data-testid="chat-restricted"
          role="status"
          className="border-t border-border bg-destructive/5 p-4 text-center text-[14px] text-foreground"
        >
          {state.muted_auto
            ? safety.mutedAuto
            : safety.muted.replace(
                "{date}",
                formatDate(lang, new Date(state.muted_until), {
                  day: "numeric",
                  month: "long",
                  hour: "2-digit",
                  minute: "2-digit",
                }),
              )}
        </p>
      ) : canWrite ? (
        <form onSubmit={submit} className="border-t border-border p-3">
          {state?.warned_at ? (
            <p
              data-testid="chat-warned"
              role="status"
              className="mb-2 rounded-[12px] border border-warning/40 bg-warning/10 px-3 py-2 text-[13px] leading-snug text-foreground"
            >
              {safety.warned}
            </p>
          ) : null}
          {error ? (
            <p role="alert" className="mb-2 px-1 text-[14px] text-destructive">
              {error}
            </p>
          ) : null}
          {composerTools ? <div className="mb-2">{composerTools(insert)}</div> : null}
          <div className="flex items-end gap-2">
            <textarea
              ref={input}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              rows={2}
              maxLength={CHAT_MAX}
              placeholder={labels.placeholder}
              aria-label={labels.placeholder}
              data-testid="chat-input"
              className="max-h-40 min-h-11 flex-1 resize-none rounded-[14px] border border-input bg-card px-4 py-2.5 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            />
            <button
              type="submit"
              disabled={!text.trim() || sending}
              aria-label={labels.send}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-50"
            >
              {sending ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Send className="h-5 w-5" />
              )}
            </button>
          </div>
          <p className="mt-1.5 hidden px-1 text-[12px] text-muted-foreground sm:block">
            {labels.hint}
          </p>
        </form>
      ) : (
        <p
          data-testid="chat-closed"
          className="border-t border-border p-4 text-center text-[14px] text-muted-foreground"
        >
          {labels.closed}
        </p>
      )}
    </>
  );
}
