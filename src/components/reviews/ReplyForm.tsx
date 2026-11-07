import { useState, type FormEvent } from "react";
import { SubmitButton } from "@/components/auth/AuthForm";
import ru from "@/i18n/ru";
import { REPLY_MAX, reviewErrorMessage, useReplyToReview } from "@/lib/reviews";

const t = ru.reviews;

/** Organizer's one-time reply to a review, shown inline under it. */
export function ReplyForm({ reviewId, onDone }: { reviewId: string; onDone: () => void }) {
  const reply = useReplyToReview();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!text.trim()) return setError(t.errors.invalid_text);
    try {
      await reply.mutateAsync({ reviewId, reply: text.trim() });
      onDone();
    } catch (err) {
      setError(reviewErrorMessage(err));
    }
  };

  return (
    <form onSubmit={submit} className="mt-4 flex flex-col gap-2">
      <textarea
        rows={3}
        maxLength={REPLY_MAX}
        autoFocus
        value={text}
        placeholder={t.replyPlaceholder}
        onChange={(e) => setText(e.target.value)}
        className="w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] text-foreground placeholder:text-muted-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
      />
      <div className="flex flex-wrap items-center justify-between gap-2 text-[13px] text-muted-foreground">
        <span>{t.replyHint.replace("{max}", String(REPLY_MAX))}</span>
        <span>
          {text.trim().length} / {REPLY_MAX}
        </span>
      </div>
      {error ? <p className="text-[14px] text-destructive">{error}</p> : null}
      <div className="flex gap-2">
        <SubmitButton loading={reply.isPending} className="h-10 w-auto px-5 text-[14px]">
          {t.replySubmit}
        </SubmitButton>
        <button
          type="button"
          onClick={onDone}
          disabled={reply.isPending}
          className="inline-flex h-10 items-center rounded-[12px] border border-border bg-card px-4 text-[14px] font-semibold text-foreground hover:bg-secondary"
        >
          {t.cancel}
        </button>
      </div>
    </form>
  );
}
