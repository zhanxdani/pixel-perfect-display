import { expect } from "@playwright/test";
import { mock } from "./esim";

/*
 * What the bot sent, as the Telegram stand-in (transitpay-mock.mjs) kept it:
 * nothing leaves the machine.
 */

export type TelegramCall = {
  method: string;
  chat_id?: number;
  text?: string;
  reply_markup?: {
    inline_keyboard?: { text: string; url?: string; web_app?: { url: string } }[][];
  };
};

export const sentTo = async (chat: number) =>
  ((await mock("/__mock/state")) as unknown as { telegram: TelegramCall[] }).telegram.filter(
    (c) => c.method === "sendMessage" && c.chat_id === chat,
  );

export const buttons = (c: TelegramCall | undefined) =>
  (c?.reply_markup?.inline_keyboard ?? []).flat();
/** Where a button leads: a page of the site opens as the Mini App when the site is https. */
export const target = (c: TelegramCall | undefined, text: string) => {
  const b = buttons(c).find((x) => x.text === text);
  return b?.url ?? b?.web_app?.url;
};

/**
 * The message with this text in a chat. Waited for: the site starts
 * telegram-notify itself after an action, and two messages to one chat go a
 * second apart, so a message may still be on its way.
 */
export async function message(chat: number, part: string): Promise<TelegramCall> {
  let found: TelegramCall | undefined;
  await expect
    .poll(
      async () => {
        found = (await sentTo(chat)).find((c) => c.text?.includes(part));
        return !!found;
      },
      { message: `Telegram: «${part}»`, timeout: 15_000 },
    )
    .toBe(true);
  return found!;
}
