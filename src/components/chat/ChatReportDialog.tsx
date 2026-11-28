import { CheckCircle2, Flag } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { FormAlert } from "@/components/auth/AuthForm";
import { primaryBtn, secondaryBtn } from "@/components/social/ProfileActions";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useLang, useT } from "@/i18n";
import {
  CHAT_REPORT_REASONS,
  chatReportErrorMessage,
  useChatSafety,
  useReportChat,
  type ChatReportKind,
  type ChatReportReason,
} from "@/lib/chatReports";
import { useFriendAction } from "@/lib/social";

/**
 * «Пожаловаться» in a chat's header (docs/chat-safety.md, шаг 2): shown once
 * reporting is open (the new edition of the policy is in force). The dialog
 * asks the reason and consent to show the last 50 messages to a moderator;
 * the database attaches them. Between friends it then offers to block.
 */
export function ChatReportButton(props: ReportTarget) {
  const t = useT().chatSafety.report;
  const safety = useChatSafety().data;
  const [open, setOpen] = useState(false);
  if (!safety?.reports_open) return null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label={t.button}
        title={t.button}
        data-testid="chat-report"
        className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-foreground"
      >
        <Flag className="h-5 w-5" />
      </button>
      {open ? <ChatReportDialog {...props} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

type ReportTarget = {
  kind: ChatReportKind;
  /** The booking's id or the friend's nickname. */
  reference: string;
  /** The other side's name: «Можно также заблокировать {name}». */
  name: string;
  /** Between friends: their account, to block them after reporting. */
  blockId?: string;
};

function ChatReportDialog({
  kind,
  reference,
  name,
  blockId,
  onClose,
}: ReportTarget & { onClose: () => void }) {
  const lang = useLang();
  const t = useT().chatSafety.report;
  const safety = useChatSafety().data;
  const report = useReportChat();
  const block = useFriendAction();
  const [reason, setReason] = useState<ChatReportReason | null>(null);
  const [comment, setComment] = useState("");
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90dvh] max-w-[460px] overflow-y-auto rounded-[16px]">
        <DialogHeader className="text-left">
          <DialogTitle className="text-[20px]">{t.title}</DialogTitle>
          <DialogDescription className="text-[15px]">{t.text}</DialogDescription>
        </DialogHeader>
        {sent ? (
          <div className="flex flex-col gap-4" data-testid="chat-report-sent">
            <p className="flex items-start gap-2 text-[15px] text-foreground">
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-success" />
              {t.sent}
            </p>
            {blockId ? (
              <>
                <p className="text-[15px] text-muted-foreground">
                  {t.blockText.replace("{name}", name)}
                </p>
                <div className="flex flex-col gap-2 sm:flex-row-reverse">
                  <button
                    type="button"
                    className={primaryBtn}
                    disabled={block.isPending}
                    onClick={() =>
                      block.mutate({ kind: "block", id: blockId }, { onSuccess: onClose })
                    }
                  >
                    {t.block}
                  </button>
                  <button type="button" className={secondaryBtn} onClick={onClose}>
                    {t.done}
                  </button>
                </div>
              </>
            ) : (
              <button type="button" className={primaryBtn} onClick={onClose}>
                {t.done}
              </button>
            )}
          </div>
        ) : (
          <form
            className="flex flex-col gap-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (!reason || !consent) return;
              setError(null);
              report.mutate(
                { kind, ref: reference, reason, comment: comment.trim() || null },
                {
                  onSuccess: () => {
                    setSent(true);
                    toast.success(t.sent);
                  },
                  onError: (err) =>
                    setError(chatReportErrorMessage(err, lang, safety?.reports_from)),
                },
              );
            }}
          >
            {error ? <FormAlert>{error}</FormAlert> : null}
            <div role="radiogroup" aria-label={t.title} className="flex flex-col gap-1">
              {CHAT_REPORT_REASONS.map((r) => (
                <label
                  key={r}
                  className="flex min-h-10 items-center gap-3 text-[15px] text-foreground"
                >
                  <input
                    type="radio"
                    name="chat-report-reason"
                    value={r}
                    checked={reason === r}
                    onChange={() => setReason(r)}
                    className="h-4 w-4 shrink-0 accent-[var(--primary)]"
                  />
                  {t.reasons[r]}
                </label>
              ))}
            </div>
            <label className="flex flex-col gap-1.5 text-[15px] font-semibold text-foreground">
              {t.comment}
              <textarea
                rows={3}
                maxLength={1000}
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                className="w-full resize-y rounded-[12px] border border-input bg-card px-4 py-3 text-[16px] font-normal text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
              />
            </label>
            <label className="flex items-start gap-3 rounded-[12px] bg-secondary px-4 py-3 text-[14px] text-foreground">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 accent-[var(--primary)]"
              />
              {t.consent}
            </label>
            <button
              type="submit"
              className={primaryBtn}
              disabled={!reason || !consent || report.isPending}
            >
              {t.send}
            </button>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}
