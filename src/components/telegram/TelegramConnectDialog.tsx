import { ChevronRight, Send } from "lucide-react";
import { useState } from "react";
import { TelegramLogo } from "@/components/auth/TelegramButton";
import { TelegramConnect } from "@/components/telegram/TelegramConnect";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useCabinetT } from "@/i18n/cabinet";
import { telegramConnected, useMyTelegramStatus } from "@/lib/telegram";

/**
 * «Подключите Telegram» in a window (docs/telegram.md): the same steps as on
 * the profile page (link the account, start the bot), opened from the quiet
 * line on the organizer's pages or when a tour goes to moderation without the
 * bot. With `onReady`, once the bot can write, a button continues what was
 * started («Отправить на модерацию»).
 */
export function TelegramConnectDialog({
  open,
  onOpenChange,
  returnTo,
  reason,
  onReady,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Where the Telegram sign-in brings the organizer back to. */
  returnTo: string;
  /** Why it is asked now (e.g. «Черновик сохранён…»); the general text otherwise. */
  reason?: string | undefined;
  onReady?: (() => void) | undefined;
}) {
  const t = useCabinetT().tourEditor.telegram;
  const status = useMyTelegramStatus();
  const connected = telegramConnected(status.data);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {/* Phones: 16 px from the edges, the text from the left like the steps under it. */}
      <DialogContent
        className="w-[calc(100%-32px)] max-w-[480px] rounded-[20px] sm:rounded-[20px]"
        bodyClassName="p-5 sm:p-6"
      >
        <DialogHeader className="pr-6 text-left">
          <DialogTitle className="flex items-center gap-2 text-[20px] leading-tight">
            <TelegramLogo />
            {t.dialogTitle}
          </DialogTitle>
          <DialogDescription className="text-[15px] leading-snug">
            {reason ?? t.dialogText}
          </DialogDescription>
        </DialogHeader>
        <TelegramConnect returnTo={returnTo} />
        {connected && onReady ? (
          <button
            type="button"
            onClick={() => {
              onOpenChange(false);
              onReady();
            }}
            className="inline-flex h-12 w-full items-center justify-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
          >
            <Send className="h-4 w-4" />
            {t.continueSubmit}
          </button>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

/**
 * A quiet line on the organizer's pages while the bot is not connected:
 * «Заявки — сразу в Telegram · Подключить». Opens the window above; gone once
 * the bot can write, and nothing while the status loads.
 */
export function TelegramNudge({ returnTo }: { returnTo: string }) {
  const t = useCabinetT().tourEditor.telegram;
  const status = useMyTelegramStatus();
  const [open, setOpen] = useState(false);
  if (!status.data) return null;
  if (telegramConnected(status.data)) {
    return open ? (
      <TelegramConnectDialog open={open} onOpenChange={setOpen} returnTo={returnTo} />
    ) : null;
  }
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex w-full items-center gap-3 rounded-[14px] border border-[#27A7E7]/30 bg-[#27A7E7]/[0.06] px-4 py-3 text-left transition-colors duration-150 hover:bg-[#27A7E7]/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        <TelegramLogo className="h-8 w-8 shrink-0" />
        <span className="min-w-0 flex-1">
          <span className="block text-[15px] font-semibold text-foreground">{t.nudgeTitle}</span>
          <span className="block text-[13px] leading-snug text-muted-foreground">
            {t.nudgeText}
          </span>
        </span>
        {/* Phones: the chevron only, so the two lines keep their width. */}
        <span className="inline-flex shrink-0 items-center gap-0.5 text-[14px] font-semibold text-primary">
          <span className="hidden sm:inline">{t.nudgeButton}</span>
          <ChevronRight className="h-4 w-4 transition-transform duration-150 group-hover:translate-x-0.5" />
        </span>
      </button>
      <TelegramConnectDialog open={open} onOpenChange={setOpen} returnTo={returnTo} />
    </>
  );
}
