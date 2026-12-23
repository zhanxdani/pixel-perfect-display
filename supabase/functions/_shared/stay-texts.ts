// The answer to a request for a stay («Отели», docs/hotels.md), in the guest's
// language: the bot (telegram-notify/hotels.ts), the letter
// (booking-emails/hotels.ts) and the notification (push-notify/templates.ts)
// say the same.

import type { Lang } from "./message-format.ts";

export type StayAnswer = "accepted" | "rejected" | "cancelled" | "expired";

export const STAY_TEXTS: Record<
  Lang,
  {
    title: Record<StayAnswer, string>;
    after: Record<StayAnswer, string>;
    address: string;
    /** «Владелец пишет»: the owner's words follow. */
    owner: string;
    openMine: string;
  }
> = {
  ru: {
    title: {
      accepted: "Вас ждут: заявка на жильё принята",
      rejected: "Заявку на жильё не приняли",
      cancelled: "Владелец отменил вашу заявку на жильё",
      expired: "Владелец не ответил на заявку на жильё",
    },
    after: {
      accepted: "Оплата — владельцу на месте.",
      rejected: "Посмотрите другие даты или другое жильё.",
      cancelled: "Посмотрите другие даты или другое жильё.",
      expired: "День заезда наступил, заявка закрыта. Попробуйте другое жильё.",
    },
    address: "Адрес",
    owner: "Владелец пишет",
    openMine: "Мои заявки",
  },
  en: {
    title: {
      accepted: "You are expected: your stay request is accepted",
      rejected: "Your stay request was declined",
      cancelled: "The owner cancelled your stay request",
      expired: "The owner did not answer your stay request",
    },
    after: {
      accepted: "You pay the owner on the spot.",
      rejected: "Try other dates or another place to stay.",
      cancelled: "Try other dates or another place to stay.",
      expired: "The day of arrival has come, the request is closed. Try another place to stay.",
    },
    address: "Address",
    owner: "The owner writes",
    openMine: "My requests",
  },
  ky: {
    title: {
      accepted: "Сизди күтүшөт: турак жайга өтүнмөңүз кабыл алынды",
      rejected: "Турак жайга өтүнмөңүз кабыл алынган жок",
      cancelled: "Ээси турак жайга өтүнмөңүздү жокко чыгарды",
      expired: "Ээси турак жайга өтүнмөңүзгө жооп берген жок",
    },
    after: {
      accepted: "Төлөм — ээсине жеринде.",
      rejected: "Башка күндөрдү же башка турак жайды караңыз.",
      cancelled: "Башка күндөрдү же башка турак жайды караңыз.",
      expired: "Келүү күнү жетти, өтүнмө жабылды. Башка турак жайды караңыз.",
    },
    address: "Дареги",
    owner: "Ээси жазат",
    openMine: "Менин өтүнмөлөрүм",
  },
};
