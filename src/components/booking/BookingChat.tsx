import { Loader2, MessageCircle, Send } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { ErrorBlock } from "@/components/LoadingBlock";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { formatDate, useLang, useT } from "@/i18n";
import {
  CHAT_MAX,
  chatErrorMessage,
  useBookingChat,
  useChatUnread,
  useMarkChatRead,
  useSendBookingMessage,
  type BookingChat as Chat,
} from "@/lib/bookingChat";
import { cn } from "@/lib/utils";

/*
 * The chat of a booking (docs/booking-chat.md): a panel on the right (full
 * screen on a phone) over «Мои заявки» or the organizer's «Заявки». The
 * messages are read again every 5 seconds while it is open and marked read;
 * Enter sends, Shift+Enter is a new line. A closed booking: read only.
 */

export type ChatBooking = { id: string; tour_title: string; desired_date: string };

export function BookingChatSheet({
  booking,
  onClose,
}: {
  booking: ChatBooking | null;
  onClose: () => void;
}) {
  return (
    <Sheet open={!!booking} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        side="right"
        data-testid="booking-chat"
        className="flex h-full w-full flex-col gap-0 p-0 sm:max-w-[480px]"
      >
        {booking ? <ChatBody key={booking.id} booking={booking} /> : null}
      </SheetContent>
    </Sheet>
  );
}

function ChatBody({ booking }: { booking: ChatBooking }) {
  const lang = useLang();
  const t = useT().booking.chat;
  const chat = useBookingChat(booking.id);
  useMarkChatRead(booking.id, chat.data);
  const date = formatDate(lang, new Date(`${booking.desired_date}T00:00:00`), {
    day: "numeric",
    month: "long",
  });
  return (
    <>
      <SheetHeader className="space-y-1 border-b border-border p-5 pr-14 text-left">
        <SheetTitle className="text-[20px] font-bold text-foreground">
          {chat.data?.other.name ?? t.title}
        </SheetTitle>
        <SheetDescription className="text-[14px] text-muted-foreground">
          {t.subtitle.replace("{tour}", booking.tour_title).replace("{date}", date)}
        </SheetDescription>
      </SheetHeader>
      {chat.isPending ? (
        <div className="flex flex-1 items-center justify-center">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" />
        </div>
      ) : chat.isError ? (
        <div className="flex-1 p-5">
          <ErrorBlock onRetry={() => void chat.refetch()} />
        </div>
      ) : (
        <Conversation bookingId={booking.id} chat={chat.data} />
      )}
    </>
  );
}

function Conversation({ bookingId, chat }: { bookingId: string; chat: Chat }) {
  const lang = useLang();
  const t = useT().booking.chat;
  const send = useSendBookingMessage(bookingId);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const list = useRef<HTMLDivElement>(null);
  const count = chat.messages.length;

  // The newest message in sight: on opening and when one arrives.
  useEffect(() => {
    const el = list.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [count]);

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    const body = text.trim();
    if (!body || send.isPending) return;
    setError(null);
    send.mutate(body, {
      onSuccess: () => setText(""),
      onError: (err) => setError(chatErrorMessage(err, lang)),
    });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      submit();
    }
  };

  // «Прочитано» under my last message, once the other side has read it.
  const lastMine = [...chat.messages].reverse().find((m) => m.mine);
  const seen = !!lastMine && !!chat.other_read_at && chat.other_read_at >= lastMine.created_at;
  const time = (iso: string) =>
    formatDate(lang, new Date(iso), {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });

  return (
    <>
      <div ref={list} className="flex flex-1 flex-col gap-2 overflow-y-auto p-5" aria-live="polite">
        {count === 0 ? (
          <div className="m-auto flex max-w-[320px] flex-col items-center gap-3 text-center">
            <span className="flex h-12 w-12 items-center justify-center rounded-full bg-secondary text-primary">
              <MessageCircle className="h-6 w-6" aria-hidden />
            </span>
            <p className="text-[15px] text-muted-foreground">
              {chat.role === "tourist" ? t.emptyTourist : t.emptyOrganizer}
            </p>
          </div>
        ) : (
          chat.messages.map((m) => (
            <div
              key={m.id}
              data-testid="chat-message"
              data-mine={m.mine ? "true" : "false"}
              className={cn(
                "max-w-[85%] rounded-[16px] px-4 py-2.5",
                m.mine
                  ? "self-end rounded-br-[6px] bg-primary text-primary-foreground"
                  : "self-start rounded-bl-[6px] bg-secondary text-foreground",
              )}
            >
              <p className="whitespace-pre-wrap break-words text-[15px] leading-snug">{m.body}</p>
              <p
                className={cn(
                  "mt-1 text-right text-[12px]",
                  m.mine ? "text-primary-foreground/75" : "text-muted-foreground",
                )}
              >
                {time(m.created_at)}
              </p>
            </div>
          ))
        )}
        {seen ? (
          <p data-testid="chat-seen" className="self-end text-[12px] text-muted-foreground">
            {t.read}
          </p>
        ) : null}
      </div>

      {chat.open ? (
        <form onSubmit={submit} className="border-t border-border p-3">
          {error ? (
            <p role="alert" className="mb-2 px-1 text-[14px] text-destructive">
              {error}
            </p>
          ) : null}
          <div className="flex items-end gap-2">
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={onKeyDown}
              rows={2}
              maxLength={CHAT_MAX}
              placeholder={t.placeholder}
              aria-label={t.placeholder}
              data-testid="chat-input"
              className="max-h-40 min-h-11 flex-1 resize-none rounded-[14px] border border-input bg-card px-4 py-2.5 text-[16px] text-foreground transition-colors duration-150 placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
            />
            <button
              type="submit"
              disabled={!text.trim() || send.isPending}
              aria-label={t.send}
              className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-50"
            >
              {send.isPending ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <Send className="h-5 w-5" />
              )}
            </button>
          </div>
          <p className="mt-1.5 hidden px-1 text-[12px] text-muted-foreground sm:block">{t.hint}</p>
        </form>
      ) : (
        <p
          data-testid="chat-closed"
          className="border-t border-border p-4 text-center text-[14px] text-muted-foreground"
        >
          {t.closed}
        </p>
      )}
    </>
  );
}

/** «Написать организатору» / «Написать туристу» with the number of unread messages. */
export function ChatButton({
  bookingId,
  role,
  onOpen,
}: {
  bookingId: string;
  role: "tourist" | "organizer";
  onOpen: () => void;
}) {
  const t = useT().booking.chat;
  const unread = useChatUnread().data?.by_booking[bookingId] ?? 0;
  return (
    <button
      type="button"
      onClick={onOpen}
      data-testid="chat-open"
      className="inline-flex h-10 items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
    >
      <MessageCircle className="h-4 w-4 text-primary" />
      {role === "tourist" ? t.openTourist : t.openOrganizer}
      {unread > 0 ? (
        <span
          data-testid="chat-unread"
          aria-label={t.newBadge.replace("{n}", String(unread))}
          className="inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[12px] font-bold leading-none text-white tabular-nums"
        >
          {unread}
        </span>
      ) : null}
    </button>
  );
}
