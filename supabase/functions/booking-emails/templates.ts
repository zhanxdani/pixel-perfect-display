// Booking emails: subject, HTML and plain text. Pure functions over one job
// from booking_emails_claim() (docs/booking-emails.md). The tourist's emails
// are in the booking's language and link to «Мои поездки»; the organizer's
// are in the organizer's language and link to the cabinet (Russian only).
// booking_reminder (docs/booking-emails.md, «Напоминания»): 12 and 36 hours
// after a request nobody answered, the facts of «Новая заявка» again.
// tour_published, tour_rejected (docs/booking-emails.md, «Модерация тура»):
// the moderation's answer to the organizer, in the organizer's language — no
// booking, the tour instead.
// xp_tourist_completed (docs/xp.md, «Отметка туриста»): the traveller marked
// the tour «took place»; the organizer can dispute it until award_after.

import { fixTourUrl, rejectionTitles } from "../_shared/tour-rejection.ts";
import { leagueDiscountLines, type LeagueDiscountData } from "../_shared/league-discount.ts";

export type Lang = "ru" | "en" | "ky";

export type BookingEmailKind =
  | "booking_new"
  | "booking_reminder"
  | "booking_accepted"
  | "booking_rejected"
  | "booking_cancelled_by_tourist"
  | "booking_cancelled_by_organizer"
  | "booking_completed"
  | "tour_published"
  | "tour_rejected"
  | "xp_tourist_completed";

export type BookingEmailJob = {
  id: string;
  kind: BookingEmailKind;
  dedupe_key: string;
  to: string;
  lang: Lang;
  /** null for the emails about a tour (tour_published, tour_rejected). */
  booking_id: string | null;
  tour_id?: string | null;
  site_url: string;
  data: {
    tour_title?: string;
    tour_slug?: string;
    organizer_name?: string;
    tourist_name?: string;
    desired_date?: string;
    participants?: number;
    comment?: string | null;
    tourist_phone?: string | null;
    tourist_email?: string | null;
    tourist_lang?: string | null;
    phone?: string | null;
    whatsapp?: string | null;
    telegram?: string | null;
    reason?: string | null;
    /** tour_published, tour_rejected: the tour and the reasons (codes); the note is `reason`. */
    tour_id?: string;
    codes?: string[];
    /** booking_reminder: 1 — the first reminder (12 h), 2 — the second (36 h); how long the traveller waits. */
    step?: number;
    hours?: number;
    /** xp_tourist_completed: until when the organizer can dispute the mark (timestamptz). */
    award_after?: string;
    /** A booking of a group trip (docs/social.md): first names, no contacts. */
    group?: {
      people?: number;
      names?: string[];
      without_account?: number;
      supplement?: boolean;
    } | null;
    /** booking_new, booking_reminder: the booking's league discount (docs/xp.md, «Награды»). */
    league_discount?: LeagueDiscountData;
  };
};

export type RenderedEmail = { subject: string; html: string; text: string };

export function escapeHtml(s: string) {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const LOCALE: Record<Lang, string> = { ru: "ru-RU", en: "en-US", ky: "ky-KG" };

/** «12 октября 2026» from yyyy-MM-dd, in the recipient's language. */
export function formatDate(value: string | undefined, lang: Lang) {
  if (!value) return "—";
  const [y, m, d] = value.split("-").map(Number);
  if (!y || !m || !d) return value;
  try {
    return new Intl.DateTimeFormat(LOCALE[lang], {
      day: "numeric",
      month: "long",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(Date.UTC(y, m - 1, d)));
  } catch {
    return value;
  }
}

/** «13 октября 2026, 14:05» (Bishkek time) from a timestamptz, in the recipient's language. */
export function formatDateTime(value: string | undefined, lang: Lang) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  try {
    return new Intl.DateTimeFormat(LOCALE[lang], {
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Bishkek",
    }).format(date);
  } catch {
    return value;
  }
}

const LANG_NAME: Record<Lang, Record<string, string>> = {
  ru: { ru: "русский", en: "английский", ky: "кыргызский" },
  en: { ru: "Russian", en: "English", ky: "Kyrgyz" },
  ky: { ru: "орусча", en: "англисче", ky: "кыргызча" },
};

const T = {
  ru: {
    footer: "Tourricon — туры по Кыргызстану от местных гидов",
    people: (n: number) => `${n} чел.`,
    date: "Дата",
    people_label: "Человек",
    comment: "Комментарий",
    reason: "Причина",
    contacts: "Контакты организатора",
    tourist_contacts: "Контакты туриста",
    language: "Язык туриста",
    group: "Группа друзей",
    groupWithout: (n: number) => `+${n} без аккаунта`,
    waiting: "Ждёт ответа",
    hours: (n: number) => `${n} ч`,
    booking_new: {
      subject: (tour: string) => `Новая заявка: ${tour}`,
      lead: (name: string, tour: string) => `${name} хочет поехать с вами: «${tour}».`,
      hint: "Ответьте в кабинете: подтвердите заявку или отклоните её. После подтверждения турист увидит ваши контакты.",
      button: "Открыть заявки",
    },
    xp_tourist_completed: {
      subject: (tour: string) => `Турист отметил тур состоявшимся: ${tour}`,
      lead: (name: string, tour: string) => `${name} отметил, что тур «${tour}» состоялся.`,
      hint: "После этого срока участники получат за тур опыт Tourricon. Если тура не было, нажмите «Оспорить» в заявке — тогда опыта не будет.",
      button: "Оспорить",
    },
    disputeUntil: "Оспорить до",
    booking_reminder: {
      subject: (tour: string) => `Заявка ждёт ответа: ${tour}`,
      lead: (name: string, tour: string) => `${name} ждёт ответа на заявку «${tour}».`,
      hint: "Подтвердите заявку или отклоните её в кабинете: без ответа турист уходит к другим организаторам.",
      button: "Открыть заявки",
    },
    booking_accepted: {
      subject: (tour: string) => `Заявка подтверждена: ${tour}`,
      lead: (org: string, tour: string) => `${org} подтвердил вашу заявку на тур «${tour}».`,
      hint: "Свяжитесь с организатором, чтобы договориться о деталях.",
      button: "Мои поездки",
    },
    booking_rejected: {
      subject: (tour: string) => `Заявка отклонена: ${tour}`,
      lead: (org: string, tour: string) => `${org} не смог принять вашу заявку на тур «${tour}».`,
      hint: "Посмотрите другие туры: похожие маршруты есть у других организаторов.",
      button: "Смотреть туры",
    },
    booking_cancelled_by_tourist: {
      subject: (tour: string) => `Турист отменил заявку: ${tour}`,
      lead: (name: string, tour: string) => `${name} отменил заявку на тур «${tour}».`,
      hint: "Место снова свободно.",
      button: "Открыть заявки",
    },
    booking_cancelled_by_organizer: {
      subject: (tour: string) => `Поездка отменена: ${tour}`,
      lead: (org: string, tour: string) => `${org} отменил вашу поездку «${tour}».`,
      hint: "Посмотрите другие туры: похожие маршруты есть у других организаторов.",
      button: "Смотреть туры",
    },
    booking_completed: {
      subject: (tour: string) => `Как прошла поездка? ${tour}`,
      lead: (org: string, tour: string) => `Поездка «${tour}» с ${org} отмечена как состоявшаяся.`,
      hint: "Оставьте отзыв: он поможет другим путешественникам и организатору. На это есть 60 дней.",
      button: "Оставить отзыв",
    },
  },
  en: {
    footer: "Tourricon — tours in Kyrgyzstan by local guides",
    people: (n: number) => `${n} ${n === 1 ? "person" : "people"}`,
    date: "Date",
    people_label: "People",
    comment: "Comment",
    reason: "Reason",
    contacts: "Operator's contacts",
    tourist_contacts: "Traveller's contacts",
    language: "Traveller's language",
    group: "Group of friends",
    groupWithout: (n: number) => `+${n} without an account`,
    waiting: "Waiting",
    hours: (n: number) => `${n} h`,
    booking_new: {
      subject: (tour: string) => `New request: ${tour}`,
      lead: (name: string, tour: string) => `${name} wants to go with you: “${tour}”.`,
      hint: "Answer in your cabinet: accept the request or decline it. Once accepted, the traveller sees your contacts.",
      button: "Open requests",
    },
    xp_tourist_completed: {
      subject: (tour: string) => `A traveller marked the tour as done: ${tour}`,
      lead: (name: string, tour: string) => `${name} marked “${tour}” as done.`,
      hint: "After this date the participants get Tourricon experience for the tour. If the tour did not take place, press “Dispute” on the request — then there is no experience.",
      button: "Dispute",
    },
    disputeUntil: "Dispute until",
    booking_reminder: {
      subject: (tour: string) => `A request is waiting for your answer: ${tour}`,
      lead: (name: string, tour: string) => `${name} is waiting for your answer about “${tour}”.`,
      hint: "Accept or decline the request in your cabinet: without an answer the traveller goes to other operators.",
      button: "Open requests",
    },
    booking_accepted: {
      subject: (tour: string) => `Request accepted: ${tour}`,
      lead: (org: string, tour: string) => `${org} accepted your request for “${tour}”.`,
      hint: "Get in touch with the operator to agree on the details.",
      button: "My trips",
    },
    booking_rejected: {
      subject: (tour: string) => `Request declined: ${tour}`,
      lead: (org: string, tour: string) => `${org} could not accept your request for “${tour}”.`,
      hint: "Have a look at other tours: other operators run similar routes.",
      button: "Browse tours",
    },
    booking_cancelled_by_tourist: {
      subject: (tour: string) => `The traveller cancelled: ${tour}`,
      lead: (name: string, tour: string) => `${name} cancelled the request for “${tour}”.`,
      hint: "The place is free again.",
      button: "Open requests",
    },
    booking_cancelled_by_organizer: {
      subject: (tour: string) => `Trip cancelled: ${tour}`,
      lead: (org: string, tour: string) => `${org} cancelled your trip “${tour}”.`,
      hint: "Have a look at other tours: other operators run similar routes.",
      button: "Browse tours",
    },
    booking_completed: {
      subject: (tour: string) => `How was the trip? ${tour}`,
      lead: (org: string, tour: string) => `Your trip “${tour}” with ${org} is marked as done.`,
      hint: "Leave a review: it helps other travellers and the operator. You have 60 days.",
      button: "Write a review",
    },
  },
  ky: {
    footer: "Tourricon — жергиликтүү гиддерден Кыргызстан боюнча турлар",
    people: (n: number) => `${n} адам`,
    date: "Күнү",
    people_label: "Адам саны",
    comment: "Комментарий",
    reason: "Себеби",
    contacts: "Уюштуруучунун байланыштары",
    tourist_contacts: "Туристтин байланыштары",
    language: "Туристтин тили",
    group: "Достор тобу",
    groupWithout: (n: number) => `+${n} аккаунтсуз`,
    waiting: "Жооп күтүүдө",
    hours: (n: number) => `${n} саат`,
    booking_new: {
      subject: (tour: string) => `Жаңы өтүнмө: ${tour}`,
      lead: (name: string, tour: string) => `${name} сиз менен барууну каалайт: «${tour}».`,
      hint: "Кабинетте жооп бериңиз: өтүнмөнү ырастаңыз же четке кагыңыз. Ырастагандан кийин турист байланыштарыңызды көрөт.",
      button: "Өтүнмөлөрдү ачуу",
    },
    xp_tourist_completed: {
      subject: (tour: string) => `Турист турду өттү деп белгиледи: ${tour}`,
      lead: (name: string, tour: string) => `${name} «${tour}» туру өттү деп белгиледи.`,
      hint: "Бул мөөнөттөн кийин катышуучулар тур үчүн Tourricon тажрыйбасын алышат. Эгер тур болбосо, өтүнмөдөгү «Талашуу» баскычын басыңыз — анда тажрыйба берилбейт.",
      button: "Талашуу",
    },
    disputeUntil: "Талашуу мөөнөтү",
    booking_reminder: {
      subject: (tour: string) => `Өтүнмө жооп күтүп жатат: ${tour}`,
      lead: (name: string, tour: string) => `${name} «${tour}» боюнча өтүнмөгө жооп күтүп жатат.`,
      hint: "Кабинетте өтүнмөнү ырастаңыз же четке кагыңыз: жооп болбосо турист башка уюштуруучуларга кетет.",
      button: "Өтүнмөлөрдү ачуу",
    },
    booking_accepted: {
      subject: (tour: string) => `Өтүнмө ырасталды: ${tour}`,
      lead: (org: string, tour: string) => `${org} «${tour}» турга өтүнмөңүздү ырастады.`,
      hint: "Деталдарды макулдашуу үчүн уюштуруучу менен байланышыңыз.",
      button: "Менин сапарларым",
    },
    booking_rejected: {
      subject: (tour: string) => `Өтүнмө четке кагылды: ${tour}`,
      lead: (org: string, tour: string) =>
        `${org} «${tour}» турга өтүнмөңүздү кабыл ала алган жок.`,
      hint: "Башка турларды караңыз: окшош маршруттар башка уюштуруучуларда бар.",
      button: "Турларды көрүү",
    },
    booking_cancelled_by_tourist: {
      subject: (tour: string) => `Турист өтүнмөнү жокко чыгарды: ${tour}`,
      lead: (name: string, tour: string) => `${name} «${tour}» турга өтүнмөнү жокко чыгарды.`,
      hint: "Орун кайра бош.",
      button: "Өтүнмөлөрдү ачуу",
    },
    booking_cancelled_by_organizer: {
      subject: (tour: string) => `Сапар жокко чыгарылды: ${tour}`,
      lead: (org: string, tour: string) => `${org} «${tour}» сапарыңызды жокко чыгарды.`,
      hint: "Башка турларды караңыз: окшош маршруттар башка уюштуруучуларда бар.",
      button: "Турларды көрүү",
    },
    booking_completed: {
      subject: (tour: string) => `Сапар кандай өттү? ${tour}`,
      lead: (org: string, tour: string) => `${org} менен «${tour}» сапарыңыз өттү деп белгиленди.`,
      hint: "Пикир калтырыңыз: ал башка саякатчыларга жана уюштуруучуга жардам берет. Буга 60 күн бар.",
      button: "Пикир жазуу",
    },
  },
} as const;

export function layout(
  lang: Lang,
  subject: string,
  paragraphs: string[],
  facts: [string, string][],
  button: { label: string; url: string },
  footer: string,
) {
  const p = (s: string) =>
    `<p style="margin:0 0 16px;font-size:16px;line-height:1.6;color:#1f2328">${escapeHtml(s)}</p>`;
  const rows = facts
    .map(
      ([k, v]) =>
        `<tr><td style="padding:4px 12px 4px 0;font-size:14px;color:#61666b;white-space:nowrap;vertical-align:top">${escapeHtml(k)}</td><td style="padding:4px 0;font-size:15px;color:#1f2328">${escapeHtml(v)}</td></tr>`,
    )
    .join("\n");
  const html = `<!doctype html>
<html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${escapeHtml(subject)}</title></head>
<body style="margin:0;padding:0;background:#f7f6f3;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f6f3;padding:24px 12px">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e8e6e1;border-radius:16px">
<tr><td style="padding:24px 28px 8px;font-size:20px;font-weight:700;color:#0f6e74">Tourricon</td></tr>
<tr><td style="padding:8px 28px 8px">
${paragraphs.map(p).join("\n")}
${rows ? `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px">${rows}</table>` : ""}
<p style="margin:8px 0 24px"><a href="${escapeHtml(button.url)}" style="display:inline-block;background:#0f6e74;color:#ffffff;text-decoration:none;font-weight:600;font-size:15px;padding:12px 22px;border-radius:12px">${escapeHtml(button.label)}</a></p>
</td></tr>
<tr><td style="padding:16px 28px 24px;border-top:1px solid #e8e6e1;font-size:13px;line-height:1.5;color:#61666b">${escapeHtml(footer)}</td></tr>
</table>
</td></tr>
</table>
</body></html>`;
  const text = [
    ...paragraphs,
    facts.map(([k, v]) => `${k}: ${v}`).join("\n"),
    `${button.label}: ${button.url}`,
    "",
    footer,
  ]
    .filter((s) => s !== "")
    .join("\n\n");
  return { html, text };
}

const base = (siteUrl: string) => siteUrl.replace(/\/+$/, "");
const prefix = (lang: Lang) => (lang === "ru" ? "" : `/${lang}`);

/** «Мои поездки», the catalog and the tour page in the tourist's language; the cabinet is Russian only. */
export const urls = {
  myTrips: (siteUrl: string, lang: Lang) => `${base(siteUrl)}${prefix(lang)}/account/bookings`,
  completed: (siteUrl: string, lang: Lang) => `${base(siteUrl)}${prefix(lang)}/account/completed`,
  tours: (siteUrl: string, lang: Lang) => `${base(siteUrl)}${prefix(lang)}/tours`,
  organizerBookings: (siteUrl: string) => `${base(siteUrl)}/organizer/bookings`,
  /** One request opened in the cabinet (its panel is kept in the address). */
  organizerBooking: (siteUrl: string, bookingId: string | null) =>
    `${base(siteUrl)}/organizer/bookings${bookingId ? `?id=${encodeURIComponent(bookingId)}` : ""}`,
};

/** «Айгерим, Нурлан, Дана +1 без аккаунта». */
export function groupLine(
  g: { names?: string[]; without_account?: number },
  without: (n: number) => string,
): string {
  const names = (g.names ?? []).join(", ");
  const extra = g.without_account ? without(g.without_account) : "";
  return [names, extra].filter(Boolean).join(" ") || "—";
}

/** The moderation's answer to the organizer (docs/booking-emails.md, «Модерация тура»). */
const TOUR_T = {
  ru: {
    published: {
      subject: (tour: string) => `Тур опубликован: ${tour}`,
      lead: (tour: string) => `«${tour}» прошёл модерацию и уже виден туристам в каталоге.`,
      hint: "Заявки придут в кабинет, в Telegram и на почту. Поправить тур можно в любой момент: изменения посмотрит модератор.",
      button: "Открыть тур",
    },
    rejected: {
      subject: (tour: string) => `Тур не прошёл модерацию: ${tour}`,
      lead: (tour: string) => `«${tour}» вернули на доработку.`,
      hint: "Исправьте тур и нажмите «Опубликовать» снова. В форме тура у каждой причины есть подсказка, как её исправить.",
      button: "Исправить тур",
    },
    whatToFix: "Что исправить",
    moderatorNote: "Пояснение модератора",
  },
  en: {
    published: {
      subject: (tour: string) => `Your tour is published: ${tour}`,
      lead: (tour: string) =>
        `“${tour}” passed moderation and travellers can see it in the catalog.`,
      hint: "Requests will come to your cabinet, Telegram and email. You can edit the tour at any time: a moderator will look at the changes.",
      button: "Open the tour",
    },
    rejected: {
      subject: (tour: string) => `Your tour did not pass moderation: ${tour}`,
      lead: (tour: string) => `“${tour}” was sent back for changes.`,
      hint: "Fix the tour and press “Publish” again. In the tour's form every reason has a hint on how to fix it.",
      button: "Fix the tour",
    },
    whatToFix: "What to fix",
    moderatorNote: "The moderator's note",
  },
  ky: {
    published: {
      subject: (tour: string) => `Тур жарыяланды: ${tour}`,
      lead: (tour: string) => `«${tour}» модерациядан өттү, туристтер аны каталогдон көрө алышат.`,
      hint: "Өтүнмөлөр кабинетке, Telegram'га жана почтага келет. Турду каалаган убакта оңдосоңуз болот: өзгөртүүлөрдү модератор карап чыгат.",
      button: "Турду ачуу",
    },
    rejected: {
      subject: (tour: string) => `Тур модерациядан өткөн жок: ${tour}`,
      lead: (tour: string) => `«${tour}» оңдоо үчүн кайтарылды.`,
      hint: "Турду оңдоп, кайра «Жарыялоо» баскычын басыңыз. Тур формасында ар бир себептин кантип оңдоо керектиги жазылган.",
      button: "Турду оңдоо",
    },
    whatToFix: "Эмнени оңдоо керек",
    moderatorNote: "Модератордун түшүндүрмөсү",
  },
} as const;

function renderTourEmail(job: BookingEmailJob, lang: Lang): RenderedEmail {
  const t = TOUR_T[lang];
  const d = job.data;
  const tour = d.tour_title ?? "—";
  const tourId = d.tour_id ?? job.tour_id ?? "";
  if (job.kind === "tour_published") {
    const k = t.published;
    const subject = k.subject(tour);
    const url = d.tour_slug
      ? `${job.site_url.replace(/\/+$/, "")}${lang === "ru" ? "" : `/${lang}`}/tours/${encodeURIComponent(d.tour_slug)}`
      : urls.tours(job.site_url, lang);
    return {
      subject,
      ...layout(
        lang,
        subject,
        [k.lead(tour), k.hint],
        [],
        { label: k.button, url },
        T[lang].footer,
      ),
    };
  }
  const k = t.rejected;
  const subject = k.subject(tour);
  const facts: [string, string][] = [];
  const reasons = rejectionTitles(d.codes, lang);
  if (reasons.length) facts.push([t.whatToFix, reasons.join("; ")]);
  if (d.reason) facts.push([t.moderatorNote, d.reason]);
  return {
    subject,
    ...layout(
      lang,
      subject,
      [k.lead(tour), k.hint],
      facts,
      { label: k.button, url: fixTourUrl(job.site_url, tourId, d.codes) },
      T[lang].footer,
    ),
  };
}

export function renderEmail(job: BookingEmailJob): RenderedEmail {
  const lang: Lang = job.lang in T ? job.lang : "ru";
  if (job.kind === "tour_published" || job.kind === "tour_rejected")
    return renderTourEmail(job, lang);
  const t = T[lang];
  const k = t[job.kind] ?? t.booking_new;
  const d = job.data;
  const tour = d.tour_title ?? "—";
  const org = d.organizer_name ?? "—";
  const tourist = d.tourist_name ?? "—";
  const subject = k.subject(tour);
  const facts: [string, string][] = [
    [t.date, formatDate(d.desired_date, lang)],
    [t.people_label, t.people(d.participants ?? 1)],
  ];
  let lead: string;
  let url: string;
  // The league discount of the booking, under the lead (docs/xp.md, «Награды»).
  let discount: string[] = [];

  switch (job.kind) {
    case "booking_new":
    case "booking_reminder": {
      lead = k.lead(tourist, tour);
      url = urls.organizerBookings(job.site_url);
      if (job.kind === "booking_reminder" && d.hours) facts.unshift([t.waiting, t.hours(d.hours)]);
      if (d.comment) facts.push([t.comment, d.comment]);
      const contacts = [d.tourist_phone, d.tourist_email].filter(Boolean).join(", ");
      if (contacts) facts.push([t.tourist_contacts, contacts]);
      if (d.tourist_lang && d.tourist_lang !== lang) {
        facts.push([t.language, LANG_NAME[lang][d.tourist_lang] ?? d.tourist_lang]);
      }
      // «Группа друзей»: one request for everyone, the members' first names.
      if (d.group) facts.push([t.group, groupLine(d.group, t.groupWithout)]);
      discount = leagueDiscountLines(d.league_discount, lang);
      break;
    }
    case "booking_accepted": {
      lead = k.lead(org, tour);
      url = urls.myTrips(job.site_url, lang);
      const contacts = [
        d.phone ? d.phone : null,
        d.whatsapp ? `WhatsApp ${d.whatsapp}` : null,
        d.telegram ? `Telegram ${d.telegram}` : null,
      ].filter(Boolean);
      if (contacts.length) facts.push([t.contacts, contacts.join(", ")]);
      break;
    }
    case "booking_rejected":
      lead = k.lead(org, tour);
      url = urls.tours(job.site_url, lang);
      if (d.reason) facts.push([t.reason, d.reason]);
      break;
    case "xp_tourist_completed":
      lead = k.lead(tourist, tour);
      url = urls.organizerBooking(job.site_url, job.booking_id);
      facts.push([t.disputeUntil, formatDateTime(d.award_after, lang)]);
      break;
    case "booking_cancelled_by_tourist":
      lead = k.lead(tourist, tour);
      url = urls.organizerBookings(job.site_url);
      if (d.reason) facts.push([t.reason, d.reason]);
      break;
    case "booking_cancelled_by_organizer":
      lead = k.lead(org, tour);
      url = urls.tours(job.site_url, lang);
      if (d.reason) facts.push([t.reason, d.reason]);
      break;
    case "booking_completed":
    default:
      lead = k.lead(org, tour);
      url = urls.completed(job.site_url, lang);
      break;
  }

  return {
    subject,
    ...layout(
      lang,
      subject,
      [lead, ...discount, k.hint],
      facts,
      { label: k.button, url },
      t.footer,
    ),
  };
}
