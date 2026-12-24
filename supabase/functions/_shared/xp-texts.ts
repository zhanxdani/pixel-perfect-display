// The texts of experience events (docs/xp.md, «Уведомления») for Telegram
// (telegram-notify/social.ts) and browser notifications (push-notify): one
// title and one line, in the recipient's language. The data is what
// _xp_event_data() writes (20261207190000_cc_xp_invites_notify.sql): the
// event's payload, its kind, its page and the names in three languages. The
// site's bell has the same texts in src/i18n (xpSocial.bell). The kyrgyz texts
// want a native speaker's reading.

export type XpLang = "ru" | "en" | "ky";
type Names = Partial<Record<XpLang, string | null>> | null | undefined;

export type XpEventData = {
  event?: string;
  event_id?: number;
  /** The page without the language prefix: /account/xp or /battle. */
  path?: string;
  localized?: boolean;
  code?: string;
  bonus?: number;
  to?: string;
  status?: string | null;
  xp?: number;
  place?: number;
  days_left?: number;
  points_needed?: number;
  achievement?: Names;
  league?: Names;
  region_names?: Names;
};

type Texts = {
  achievement: (name: string, xp: number) => [string, string];
  leagueUp: (league: string) => [string, string];
  leagueDown: (league: string) => [string, string];
  claimApproved: (xp: number) => [string, string];
  claimRejected: () => [string, string];
  claimInfo: () => [string, string];
  /** The decision was undone: the claim waits again (docs/xp-claims.md). */
  claimReopened: () => [string, string];
  battlePlace: (region: string, place: number) => [string, string];
  battleEnding: (region: string, days: number, points: number) => [string, string];
  /** The same for the region in first place: nothing to catch up with. */
  battleLeading: (region: string, days: number) => [string, string];
  seasonResult: (region: string, place: number) => [string, string];
  battleOther: () => [string, string];
  open: string;
};

const T: Record<XpLang, Texts> = {
  ru: {
    achievement: (name, xp) => [
      "Новое достижение",
      `«${name}»${xp ? ` · +${xp} XP` : ""}. Поделитесь картинкой с друзьями.`,
    ],
    leagueUp: (league) => ["Новая лига!", `Теперь вы — ${league}. Посмотрите, что она открывает.`],
    leagueDown: (league) => ["Лига сменилась", `Ваша лига теперь — ${league}.`],
    claimApproved: (xp) => ["Заявка на поход одобрена", `+${xp} XP к вашему опыту.`],
    claimRejected: () => ["Заявка на поход отклонена", "Причина — в разделе «Опыт и награды»."],
    claimInfo: () => [
      "Нужно уточнить заявку на поход",
      "Модератор просит дополнить заявку — это можно сделать один раз.",
    ],
    claimReopened: () => [
      "Заявка на поход снова на проверке",
      "Решение отменено, модератор посмотрит заявку ещё раз.",
    ],
    battlePlace: (region, place) => ["Батл областей", `«${region}» теперь на ${place}-м месте!`],
    battleEnding: (region, days, points) => [
      "Батл областей",
      `До конца сезона дней: ${days}. «${region}» — до места выше не хватает очков: ${points}.`,
    ],
    battleLeading: (region, days) => [
      "Батл областей",
      `До конца сезона дней: ${days}. «${region}» на первом месте — удержите его!`,
    ],
    seasonResult: (region, place) => ["Итоги сезона", `«${region}» — ${place}-е место в батле.`],
    battleOther: () => ["Батл областей", "Новости вашей области в батле."],
    open: "Открыть",
  },
  en: {
    achievement: (name, xp) => [
      "New achievement",
      `“${name}”${xp ? ` · +${xp} XP` : ""}. Share the picture with your friends.`,
    ],
    leagueUp: (league) => ["New league!", `You are ${league} now. See what it unlocks.`],
    leagueDown: (league) => ["Your league changed", `Your league is now ${league}.`],
    claimApproved: (xp) => ["Hike claim approved", `+${xp} XP to your experience.`],
    claimRejected: () => ["Hike claim declined", "The reason is in «Experience and rewards»."],
    claimInfo: () => [
      "Your hike claim needs details",
      "A moderator asks you to add to your claim — you can do it once.",
    ],
    claimReopened: () => [
      "Your hike claim is under review again",
      "The decision was undone, a moderator will look at your claim again.",
    ],
    battlePlace: (region, place) => ["Battle of Regions", `${region} rose to place ${place}!`],
    battleEnding: (region, days, points) => [
      "Battle of Regions",
      `Days left in the season: ${days}. Points ${region} needs to go one place up: ${points}.`,
    ],
    battleLeading: (region, days) => [
      "Battle of Regions",
      `Days left in the season: ${days}. ${region} is in first place — keep it!`,
    ],
    seasonResult: (region, place) => [
      "Season results",
      `${region} — place ${place} in the battle.`,
    ],
    battleOther: () => ["Battle of Regions", "News of your region in the battle."],
    open: "Open",
  },
  ky: {
    achievement: (name, xp) => [
      "Жаңы жетишкендик",
      `«${name}»${xp ? ` · +${xp} XP` : ""}. Сүрөттү досторуңуз менен бөлүшүңүз.`,
    ],
    leagueUp: (league) => ["Жаңы лига!", `Сиз эми — ${league}. Ал эмнелерди ачарын көрүңүз.`],
    leagueDown: (league) => ["Лига өзгөрдү", `Сиздин лигаңыз эми — ${league}.`],
    claimApproved: (xp) => ["Жөө жүрүш арызы жактырылды", `Тажрыйбаңызга +${xp} XP.`],
    claimRejected: () => [
      "Жөө жүрүш арызы четке кагылды",
      "Себеби — «Тажрыйба жана сыйлыктар» бөлүмүндө.",
    ],
    claimInfo: () => [
      "Жөө жүрүш арызын тактоо керек",
      "Модератор арызды толуктоону суранат — муну бир жолу жасаса болот.",
    ],
    claimReopened: () => [
      "Жөө жүрүш арызы кайрадан текшерилүүдө",
      "Чечим жокко чыгарылды, модератор арызды дагы бир жолу карайт.",
    ],
    battlePlace: (region, place) => ["Облустар баттлы", `«${region}» ${place}-орунга көтөрүлдү!`],
    battleEnding: (region, days, points) => [
      "Облустар баттлы",
      `Сезондун аягына чейин калган күндөр: ${days}. «${region}» — бир орун жогору көтөрүлүү үчүн жетишпеген упай: ${points}.`,
    ],
    battleLeading: (region, days) => [
      "Облустар баттлы",
      `Сезондун аягына чейин калган күндөр: ${days}. «${region}» биринчи орунда — аны сактап калыңыз!`,
    ],
    seasonResult: (region, place) => ["Сезондун жыйынтыгы", `«${region}» — баттлда ${place}-орун.`],
    battleOther: () => ["Облустар баттлы", "Облусуңуздун баттлдагы жаңылыктары."],
    open: "Ачуу",
  },
};

export const xpLang = (value: unknown): XpLang => (value === "en" || value === "ky" ? value : "ru");

const pick = (names: Names, lang: XpLang, fallback = ""): string =>
  (names?.[lang] || names?.ru || fallback).trim();

/** [title, line] of an experience event in the language. */
export function xpEventText(d: XpEventData, lang: XpLang): [string, string] {
  const t = T[lang];
  const region = pick(d.region_names, lang, "—");
  switch (d.event) {
    case "achievement_unlocked":
      return t.achievement(pick(d.achievement, lang, d.code ?? ""), d.bonus ?? 0);
    case "league_up":
      return t.leagueUp(pick(d.league, lang, d.to ?? ""));
    case "league_down":
      return t.leagueDown(pick(d.league, lang, d.to ?? ""));
    case "claim_decided":
      if (d.status === "approved") return t.claimApproved(d.xp ?? 0);
      if (d.status === "info_requested") return t.claimInfo();
      if (d.status === "pending") return t.claimReopened();
      return t.claimRejected();
    case "battle_region_place":
      return t.battlePlace(region, d.place ?? 0);
    case "battle_season_ending":
      return d.points_needed
        ? t.battleEnding(region, d.days_left ?? 0, d.points_needed)
        : t.battleLeading(region, d.days_left ?? 0);
    case "season_result":
      return t.seasonResult(region, d.place ?? 0);
    default:
      return t.battleOther();
  }
}

/** The word of the button that opens the event's page. */
export const xpOpenLabel = (lang: XpLang): string => T[lang].open;

/** The page of the event in the language: /account/xp → /en/account/xp. */
export function xpEventPath(d: XpEventData, lang: XpLang): string {
  const path = d.path && d.path.startsWith("/") && !d.path.startsWith("//") ? d.path : "/account";
  return lang === "ru" ? path : `/${lang}${path}`;
}
