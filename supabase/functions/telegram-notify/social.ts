// Telegram messages about friends and group trips (docs/social.md): their own
// queue (telegram_social_claim / telegram_social_mark), so a version of this
// function without these templates never gets them, and the common queue
// (templates.ts) stays as it is. Short, in the recipient's language, a button
// to the friends or the trip page. Also the «Группа друзей» line of the
// organizer's «new booking» (templates.ts).

import { appButton, escapeHtml, type InlineKeyboard } from "../_shared/telegram-api.ts";
import { xpEventPath, xpEventText, xpOpenLabel, type XpEventData } from "../_shared/xp-texts.ts";

type Lang = "ru" | "en" | "ky";

export type SocialJob = {
  id: string;
  /** Set by telegram_social_claim: marked with telegram_social_mark. */
  social: true;
  kind:
    | "friend_request"
    | "trip_invite"
    | "trip_join_request"
    | "trip_member_joined"
    | "trip_status"
    /** An experience event (docs/xp.md): data is _xp_event_data(). */
    | "xp";
  dedupe_key: string;
  chat_id: number;
  lang: Lang;
  user_id: string | null;
  site_url: string;
  data: {
    /** Who did it (first name), the tour, the trip's link code, trip_status: what happened. */
    actor_name?: string | null;
    tour_title?: string | null;
    trip_code?: string | null;
    status?: string | null;
  } & XpEventData;
};

/** A booking of a group trip (booking_emails_queue): first names, no contacts. */
export type BookingGroup = { names?: string[]; without_account?: number } | null | undefined;

type TripStatus = "accepted" | "rejected" | "completed" | "cancelled" | "approved" | "dropped";

const S: Record<
  Lang,
  {
    friend_request: (name: string) => string;
    trip_invite: (name: string, tour: string) => string;
    trip_join_request: (name: string, tour: string) => string;
    trip_member_joined: (name: string, tour: string) => string;
    trip_status: Record<TripStatus, (tour: string) => string>;
    openFriends: string;
    openTrip: string;
    group: string;
    groupWithout: (n: number) => string;
  }
> = {
  ru: {
    friend_request: (name) =>
      `👋 <b>Заявка в друзья</b>\n${name} хочет добавить вас в друзья на Tourricon.`,
    trip_invite: (name, tour) =>
      `🧭 <b>Приглашение в поездку</b>\n${name} зовёт вас в поездку «${tour}». Одна заявка организатору на всех.`,
    trip_join_request: (name, tour) =>
      `🙋 <b>Просятся в поездку</b>\n${name} хочет поехать с вами: «${tour}». Возьмите или откажите на странице поездки.`,
    trip_member_joined: (name, tour) => `✅ <b>${name} в деле</b>\nПоездка «${tour}».`,
    trip_status: {
      accepted: (tour) =>
        `✅ <b>Поездка подтверждена</b>\nОрганизатор подтвердил поездку «${tour}».`,
      rejected: (tour) =>
        `❌ <b>Поездку не приняли</b>\nОрганизатор не смог принять поездку «${tour}».`,
      completed: (tour) =>
        `🏁 <b>Поездка состоялась</b>\n«${tour}». Оставьте отзыв: на это есть 60 дней.`,
      cancelled: (tour) => `↩️ <b>Поездка отменена</b>\n«${tour}».`,
      approved: (tour) => `✅ <b>Вас взяли в поездку</b>\n«${tour}».`,
      dropped: (tour) =>
        `❌ <b>Место в поездке не подтверждено</b>\n«${tour}»: дополнение к группе отклонено или отменено.`,
    },
    openFriends: "Открыть друзей",
    openTrip: "Открыть поездку",
    group: "Группа друзей",
    groupWithout: (n) => `+${n} без аккаунта`,
  },
  en: {
    friend_request: (name) =>
      `👋 <b>Friend request</b>\n${name} wants to add you as a friend on Tourricon.`,
    trip_invite: (name, tour) =>
      `🧭 <b>Trip invitation</b>\n${name} invites you on the trip “${tour}”. One request to the tour operator for everyone.`,
    trip_join_request: (name, tour) =>
      `🙋 <b>Someone asks to join</b>\n${name} wants to go with you: “${tour}”. Accept or decline on the trip's page.`,
    trip_member_joined: (name, tour) => `✅ <b>${name} is in</b>\nThe trip “${tour}”.`,
    trip_status: {
      accepted: (tour) => `✅ <b>Trip accepted</b>\nThe tour operator accepted the trip “${tour}”.`,
      rejected: (tour) =>
        `❌ <b>Trip declined</b>\nThe tour operator could not accept the trip “${tour}”.`,
      completed: (tour) =>
        `🏁 <b>The trip took place</b>\n“${tour}”. Leave a review: you have 60 days.`,
      cancelled: (tour) => `↩️ <b>Trip cancelled</b>\n“${tour}”.`,
      approved: (tour) => `✅ <b>You are in the trip</b>\n“${tour}”.`,
      dropped: (tour) =>
        `❌ <b>Your place is not confirmed</b>\n“${tour}”: the addition to the group was declined or cancelled.`,
    },
    openFriends: "Open friends",
    openTrip: "Open the trip",
    group: "Group of friends",
    groupWithout: (n) => `+${n} without an account`,
  },
  ky: {
    friend_request: (name) =>
      `👋 <b>Достукка өтүнмө</b>\n${name} сизди Tourricon'до досторго кошкусу келет.`,
    trip_invite: (name, tour) =>
      `🧭 <b>Сапарга чакыруу</b>\n${name} сизди «${tour}» сапарына чакырат. Уюштуруучуга баарыңыз үчүн бир өтүнмө.`,
    trip_join_request: (name, tour) =>
      `🙋 <b>Сапарга кошулууну суранышат</b>\n${name} сиз менен баргысы келет: «${tour}». Сапардын барагында кабыл алыңыз же баш тартыңыз.`,
    trip_member_joined: (name, tour) => `✅ <b>${name} барат</b>\n«${tour}» сапары.`,
    trip_status: {
      accepted: (tour) => `✅ <b>Сапар ырасталды</b>\nУюштуруучу «${tour}» сапарын ырастады.`,
      rejected: (tour) =>
        `❌ <b>Сапар кабыл алынган жок</b>\nУюштуруучу «${tour}» сапарын кабыл ала алган жок.`,
      completed: (tour) => `🏁 <b>Сапар өттү</b>\n«${tour}». Пикир калтырыңыз: буга 60 күн бар.`,
      cancelled: (tour) => `↩️ <b>Сапар жокко чыгарылды</b>\n«${tour}».`,
      approved: (tour) => `✅ <b>Сизди сапарга алышты</b>\n«${tour}».`,
      dropped: (tour) =>
        `❌ <b>Сапардагы орун ырасталган жок</b>\n«${tour}»: топко кошумча четке кагылды же жокко чыгарылды.`,
    },
    openFriends: "Досторду ачуу",
    openTrip: "Сапарды ачуу",
    group: "Достор тобу",
    groupWithout: (n) => `+${n} аккаунтсуз`,
  },
};

const base = (siteUrl: string) => siteUrl.replace(/\/+$/, "");
const prefix = (lang: Lang) => (lang === "ru" ? "" : `/${lang}`);
const urls = {
  friends: (s: string, l: Lang) => `${base(s)}${prefix(l)}/account/friends?tab=friends`,
  trip: (s: string, l: Lang, code: string) =>
    `${base(s)}${prefix(l)}/trips/${encodeURIComponent(code)}`,
};

export const isSocialJob = (job: object): job is SocialJob =>
  "social" in job && (job as { social?: unknown }).social === true;

export function renderSocialMessage(job: SocialJob): {
  text: string;
  reply_markup?: InlineKeyboard;
} {
  const lang: Lang = S[job.lang] ? job.lang : "ru";
  const t = S[lang];
  const d = job.data ?? {};
  const e = (v: string | null | undefined) => escapeHtml(String(v ?? "—"));
  if (job.kind === "xp") {
    const [title, line] = xpEventText(d, lang);
    return {
      text: `🏆 <b>${escapeHtml(title)}</b>\n${escapeHtml(line)}`,
      reply_markup: {
        inline_keyboard: [
          [appButton(xpOpenLabel(lang), `${base(job.site_url)}${xpEventPath(d, lang)}`)],
        ],
      },
    };
  }
  if (job.kind === "friend_request") {
    return {
      text: t.friend_request(e(d.actor_name)),
      reply_markup: {
        inline_keyboard: [[appButton(t.openFriends, urls.friends(job.site_url, lang))]],
      },
    };
  }
  const tour = e(d.tour_title);
  const text =
    job.kind === "trip_status"
      ? (t.trip_status[d.status as TripStatus] ?? t.trip_status.accepted)(tour)
      : t[job.kind](e(d.actor_name), tour);
  return d.trip_code
    ? {
        text,
        reply_markup: {
          inline_keyboard: [[appButton(t.openTrip, urls.trip(job.site_url, lang, d.trip_code))]],
        },
      }
    : { text };
}

/** «Группа друзей: Айгерим, Айбек +1 без аккаунта» for the organizer's «new booking». */
export function groupFact(group: BookingGroup, lang: Lang): string | null {
  if (!group) return null;
  const t = S[S[lang] ? lang : "ru"];
  const names = (group.names ?? []).map((n) => escapeHtml(String(n))).join(", ");
  const extra = group.without_account ? t.groupWithout(group.without_account) : "";
  return `${t.group}: ${[names, extra].filter(Boolean).join(" ") || "—"}`;
}

type Rpc = <T = unknown>(fn: string, args?: Record<string, unknown>) => Promise<T>;

/**
 * The next messages about friends and trips. A database without the social
 * migration answers 404: then none, for as long as this instance lives. Any
 * other error: none this time, so the bookings' messages still go.
 */
let socialQueue = true;
export async function claimSocial(rpc: Rpc): Promise<SocialJob[]> {
  if (!socialQueue) return [];
  try {
    return await rpc<SocialJob[]>("telegram_social_claim", { p_limit: 20 });
  } catch (e) {
    const message = String((e as Error).message);
    if (/: 404 /.test(message)) socialQueue = false;
    else console.error(`[telegram-notify] social claim failed: ${message.slice(0, 300)}`);
    return [];
  }
}
