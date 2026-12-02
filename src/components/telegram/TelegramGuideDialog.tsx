import { Bell, Check, KeyRound, MessageSquareReply } from "lucide-react";
import type { ReactNode } from "react";
import { TelegramLogo } from "@/components/auth/TelegramButton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { telegramConnected, type TelegramStatus } from "@/lib/telegram";

/**
 * «Как это работает» (docs/telegram.md): why connect Telegram and the three
 * steps to it, with the person's own step marked from their status.
 */
export function TelegramGuideDialog({
  open,
  onOpenChange,
  status,
  action,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  status: TelegramStatus | undefined;
  /** The button for the current step (link, open the bot), rendered by the caller. */
  action?: ReactNode;
}) {
  const t = useT().auth.telegram.guide;
  const connected = telegramConnected(status);
  // 0: not linked; 1: linked, the bot cannot write yet; 2: done.
  const current = connected ? 2 : status?.linked ? 1 : 0;
  const benefits = [
    { icon: Bell, ...t.benefits.instant },
    { icon: MessageSquareReply, ...t.benefits.answer },
    { icon: KeyRound, ...t.benefits.signIn },
  ];
  const steps = [t.steps.link, t.steps.start, t.steps.done];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="max-w-[520px] rounded-[16px]"
        header={
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-[20px]">
              <TelegramLogo />
              {t.title}
            </DialogTitle>
            <DialogDescription className="text-[15px]">{t.subtitle}</DialogDescription>
          </DialogHeader>
        }
      >
        <ul className="flex flex-col gap-3">
          {benefits.map(({ icon: Icon, title, text }) => (
            <li key={title} className="flex gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[10px] bg-secondary text-primary">
                <Icon className="h-5 w-5" />
              </span>
              <span>
                <span className="block text-[15px] font-semibold text-foreground">{title}</span>
                <span className="block text-[14px] text-muted-foreground">{text}</span>
              </span>
            </li>
          ))}
        </ul>

        <h3 className="mt-2 text-[15px] font-semibold text-foreground">{t.stepsTitle}</h3>
        <ol className="flex flex-col gap-2">
          {steps.map((step, i) => {
            const done = i < current || (i === 2 && connected);
            const active = i === current && !connected;
            return (
              <li
                key={step.title}
                className={cn(
                  "flex gap-3 rounded-[12px] border px-3 py-2.5",
                  active ? "border-primary bg-secondary" : "border-border",
                )}
              >
                <span
                  className={cn(
                    "flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[13px] font-semibold",
                    done
                      ? "bg-primary text-primary-foreground"
                      : active
                        ? "border border-primary text-primary"
                        : "border border-border text-muted-foreground",
                  )}
                  aria-hidden
                >
                  {done ? <Check className="h-4 w-4" /> : i + 1}
                </span>
                <span>
                  <span className="block text-[15px] font-semibold text-foreground">
                    {step.title}
                    {active ? (
                      <span className="ml-2 text-[12px] font-medium text-primary">
                        {t.youAreHere}
                      </span>
                    ) : null}
                  </span>
                  <span className="block text-[14px] text-muted-foreground">{step.text}</span>
                </span>
              </li>
            );
          })}
        </ol>
        {action ? <div className="mt-1 flex flex-wrap gap-2">{action}</div> : null}
        <p className="text-[13px] text-muted-foreground">{t.privacy}</p>
      </DialogContent>
    </Dialog>
  );
}
