/**
 * The ram helper's logic (docs/kochkor-helper.md): plain rules, no AI. Tour
 * picking uses the catalog's own filters (src/lib/catalog.ts) and a typed
 * question the catalog's own search (src/lib/useSmartSearch.ts), so the ram and
 * the catalog never disagree; the packing list and the answers are fixed rules
 * and texts from the dictionary.
 */
import { stripLang, type Dict, type SiteLang } from "@/i18n";
import {
  DURATIONS,
  durationPatch,
  filterCatalogTours,
  type CatalogPopularity,
  type CatalogSearch,
  type DurationId,
} from "@/lib/catalog";
import type { CatalogTour } from "@/lib/tours";
import type { TourCardFormat } from "@/types/carousels";

export const FLOWS = [
  "tour",
  "pack",
  "help",
  "popular",
  "season",
  "human",
  "phrases",
  "quiz",
] as const;
export type Flow = (typeof FLOWS)[number];

/* ---------------- Picking a tour ---------------- */

/** Price ceilings per person, in som («до 5 000 сом» …). */
export const BUDGETS = [5000, 15000, 30000] as const;
export const DURATION_IDS = DURATIONS.map((d) => d.id) as DurationId[];
export const FORMATS: TourCardFormat[] = ["group", "individual"];

/** The answers to «Что вам ближе / Сколько времени / Бюджет / Как ехать»; null: «Не важно». */
export type TourAnswers = {
  category: string | null;
  duration: DurationId | null;
  price: number | null;
  format: TourCardFormat | null;
};

/** The catalog search for the answers: the same address the catalog opens with. */
export function tourSearch(a: TourAnswers): CatalogSearch {
  const s: CatalogSearch = { sort: "popular" };
  if (a.category) s.category = a.category;
  const d = durationPatch(a.duration);
  if (d.min_hours) s.min_hours = d.min_hours;
  if (d.max_hours) s.max_hours = d.max_hours;
  if (a.price) s.price_max = a.price;
  if (a.format) s.format = a.format;
  return s;
}

/**
 * The best tours for the answers: «Популярное» first, then 👍 and rating. With
 * nothing exact, the answers are loosened one by one — budget, then format,
 * then duration (the kind of tour stays) — and `relaxed` says so.
 */
export function pickTours(
  tours: readonly CatalogTour[],
  a: TourAnswers,
  popularity?: CatalogPopularity,
): { list: CatalogTour[]; search: CatalogSearch; relaxed: boolean } {
  const tries: TourAnswers[] = [
    a,
    { ...a, price: null },
    { ...a, price: null, format: null },
    { ...a, price: null, format: null, duration: null },
  ];
  for (const [i, t] of tries.entries()) {
    const search = tourSearch(t);
    const list = filterCatalogTours(tours, search, popularity);
    if (list.length) return { list, search, relaxed: i > 0 };
  }
  return { list: [], search: tourSearch(a), relaxed: false };
}

/** A catalog address for a search: /tours?category=…&sort=popular, in the page's language. */
export function catalogHref(base: string, s: CatalogSearch): string {
  const params = new URLSearchParams();
  for (const [k, v] of Object.entries(s)) if (v !== undefined && v !== "") params.set(k, String(v));
  const q = params.toString();
  return q ? `${base}?${q}` : base;
}

/* ---------------- What to bring ---------------- */

export const PACK_KINDS = ["hike", "horse", "jeep", "city"] as const;
export const PACK_SEASONS = ["summer", "shoulder", "winter"] as const;
export const PACK_NIGHTS = ["none", "yurt", "tent", "hotel"] as const;
export type PackKind = (typeof PACK_KINDS)[number];
export type PackSeason = (typeof PACK_SEASONS)[number];
export type PackNight = (typeof PACK_NIGHTS)[number];
export type PackItem = keyof Dict["ram"]["pack"]["items"];
export type PackGroup = keyof Dict["ram"]["pack"]["groups"];

/** The list for a kind of trip, a season and a night: fixed rules, reviewed by people. */
export function packingList(
  kind: PackKind,
  season: PackSeason,
  night: PackNight,
): { group: PackGroup; items: PackItem[] }[] {
  const hike = kind === "hike";
  const outdoors = kind !== "city";
  const coldNight = night === "yurt" || night === "tent";
  const cold = season !== "summer" || coldNight;
  const when = (on: boolean, item: PackItem): PackItem[] => (on ? [item] : []);
  const groups: { group: PackGroup; items: PackItem[] }[] = [
    {
      group: "docs",
      items: [
        "passport",
        ...when(outdoors, "cash"),
        ...when(hike || kind === "horse", "insurance"),
      ],
    },
    {
      group: "clothes",
      items: [
        hike ? "boots" : "shoes",
        ...when(kind === "horse", "pants"),
        ...when(season === "winter", "thermal"),
        "fleece",
        ...when(cold, "jacket"),
        ...when(cold, "hat"),
        "rain",
        "sun",
      ],
    },
    {
      group: "gear",
      items: [
        ...when(hike, "backpack"),
        ...when(night === "tent", "sleeping"),
        ...when(outdoors || coldNight, "torch"),
        "bottle",
        "power",
      ],
    },
    {
      group: "care",
      items: [
        "sunscreen",
        "meds",
        "plasters",
        ...when(kind === "jeep", "motion"),
        ...when(season === "summer" && outdoors, "mosquito"),
      ],
    },
  ];
  return groups.filter((g) => g.items.length > 0);
}

/* ---------------- Answers and places ---------------- */

export const HELP_IDS = ["book", "pay", "cancel", "wish", "organizer"] as const;
export type HelpId = (typeof HELP_IDS)[number];

export const PLACE_IDS = [
  "sonkul",
  "issykkul",
  "alaarcha",
  "karakol",
  "arslanbob",
  "tashrabat",
  "bishkek",
] as const;
export type PlaceId = (typeof PLACE_IDS)[number];

/* ---------------- Typed questions ---------------- */

export type Intent =
  | { kind: "flow"; flow: Flow }
  | { kind: "help"; id: HelpId }
  | { kind: "season"; place: PlaceId }
  | { kind: "search" };

/** Word beginnings in Russian, English and Kyrgyz: whoever types in whichever language. */
const STEMS: { intent: Intent; words: string[] }[] = [
  {
    intent: { kind: "flow", flow: "human" },
    words: [
      "человек",
      "оператор",
      "поддержк",
      "менеджер",
      "позвон",
      "human",
      "support",
      "operator",
      "manager",
      "адам",
      "колдоо",
    ],
  },
  { intent: { kind: "help", id: "cancel" }, words: ["отмен", "cancel", "жокко"] },
  { intent: { kind: "help", id: "pay" }, words: ["оплат", "заплат", "предоплат", "pay", "төлө"] },
  { intent: { kind: "help", id: "book" }, words: ["заявк", "заброн", "бронир", "book", "өтүнмө"] },
  {
    intent: { kind: "help", id: "wish" },
    words: ["хочу поехать", "нравится", "wishlist", "want to go", "баргым келет"],
  },
  {
    intent: { kind: "help", id: "organizer" },
    words: [
      "стать организатор",
      "свой тур",
      "свои тур",
      "разместить тур",
      "become a tour operator",
      "list my tour",
      "уюштуруучу бол",
    ],
  },
  {
    intent: { kind: "flow", flow: "pack" },
    words: [
      "взять",
      "вещи",
      "вещей",
      "собрать",
      "собраться",
      "рюкзак",
      "одеть",
      "одежд",
      "надеть",
      "pack",
      "bring",
      "wear",
      "clothes",
      "алып",
      "кийим",
    ],
  },
  {
    intent: { kind: "flow", flow: "popular" },
    words: ["популярн", "лучшие тур", "топ", "popular", "best tour", "top tour", "популярдуу"],
  },
  {
    intent: { kind: "flow", flow: "season" },
    words: [
      "когда",
      "сезон",
      "погод",
      "холодн",
      "тепл",
      "when",
      "season",
      "weather",
      "качан",
      "аба ырайы",
    ],
  },
  {
    intent: { kind: "flow", flow: "tour" },
    words: [
      "подобр",
      "посовет",
      "выбрать тур",
      "куда поехать",
      "pick a tour",
      "recommend",
      "suggest",
      "where to go",
      "тандап",
    ],
  },
];

const PLACES: Record<PlaceId, string[]> = {
  sonkul: [
    "сон-кул",
    "сонкул",
    "сон кул",
    "son-kul",
    "son kul",
    "songkol",
    "song-kol",
    "соң-көл",
    "соңкөл",
  ],
  issykkul: ["иссык", "issyk", "ысык", "ыссык"],
  alaarcha: ["ала-арч", "алаарч", "ала арч", "ala-archa", "ala archa", "alaarcha"],
  karakol: ["каракол", "karakol"],
  arslanbob: ["арсланбоб", "arslanbob"],
  tashrabat: ["таш-рабат", "ташрабат", "таш рабат", "tash-rabat", "tash rabat"],
  bishkek: ["бишкек", "bishkek"],
};

/**
 * What a typed question is about. A place with «когда/сезон» is its season; a
 * known topic opens its button; anything else is a tour search.
 */
export function detectIntent(text: string): Intent {
  const t = text.toLowerCase().replace(/ё/g, "е");
  const has = (words: string[]) => words.some((w) => t.includes(w.replace(/ё/g, "е")));
  const place = (Object.keys(PLACES) as PlaceId[]).find((id) => has(PLACES[id]));
  const seasonWords = STEMS.find((s) => s.intent.kind === "flow" && s.intent.flow === "season")!;
  if (place && has(seasonWords.words)) return { kind: "season", place };
  for (const s of STEMS) if (has(s.words)) return s.intent;
  return { kind: "search" };
}

/* ---------------- The language of a typed question (docs/kochkor-helper.md, «Язык разговора») ---------------- */

/** Common words only one of the languages has: a question with them is in that language. */
const LANG_WORDS: Record<SiteLang, Set<string>> = {
  ru: new Set(
    (
      "как что где когда куда какой какая какие какое каких сколько почему зачем хочу хотим хотел " +
      "можно нужно нужен нужна надо есть это этот эта для или мне меня нам нас вы вас вам я мы " +
      "и в во на по с со из к у о об от до за не да нет пожалуйста привет здравствуйте спасибо " +
      "туры тура туров поехать поездка поездку лучше взять погода сезон лето летом зима зимой " +
      "осень весна озеро горы лошади недорого дешево дешевле посоветуйте подскажите расскажите"
    ).split(" "),
  ),
  ky: new Set(
    (
      "кандай канча кайда качан эмне эмнеге эмнени кайсы барбы бар жок керек жакшы рахмат салам " +
      "саламатсызбы менен жана болот болобу барам барабыз барсак келет мага сага биз силер сиз мен " +
      "турлар турду туру жардам айтып бериңиз кылып кантип алуу алып баруу деген"
    ).split(" "),
  ),
  en: new Set(
    (
      "the a an to of in on at for with and or is are do does can could would i me my you your we " +
      "what where when which how why who want need looking tour tours trip trips best good please " +
      "hello hi hey thanks thank help any some there this that it from about day days price cheap " +
      "horse lake mountains hike hiking go going travel bring pack weather season popular summer winter"
    ).split(" "),
  ),
};

/** Letters and long vowels of Kyrgyz that Russian does not write. */
const KY_MARK = /[ңөү]|аа|оо|уу|ээ|ыы/;

/**
 * The language a typed question is written in, or null when it is not sure.
 * A single word never counts («Issyk-Kul», «Иссык-Куль», «ok» are not a
 * language); then Latin letters mean English if English words are there,
 * Cyrillic means Kyrgyz or Russian by the words and letters only one has.
 */
export function detectLang(text: string): SiteLang | null {
  const lower = text.toLowerCase().replace(/ё/g, "е");
  // A hyphenated name is one word: «Ысык-Көл», «Issyk-Kul».
  const words = lower.match(/[a-zа-яңөү]+(?:-[a-zа-яңөү]+)*/g) ?? [];
  if (words.length < 2) return null;
  const latin = (lower.match(/[a-z]/g) ?? []).length;
  const cyrillic = (lower.match(/[а-яңөү]/g) ?? []).length;
  if (latin > cyrillic) return words.some((w) => LANG_WORDS.en.has(w)) ? "en" : null;
  const ky = words.filter((w) => LANG_WORDS.ky.has(w) || KY_MARK.test(w)).length;
  const ru = words.filter((w) => LANG_WORDS.ru.has(w)).length;
  if (ky > ru) return "ky";
  if (ru > ky) return "ru";
  return null;
}

/* ---------------- A tour's own list (docs/kochkor-helper.md, «Что взять в этот тур») ---------------- */

/** The season now, by the month in Bishkek. */
export function seasonNow(now: Date = new Date()): PackSeason {
  const month = new Date(now.getTime() + 6 * 3600_000).getUTCMonth(); // UTC+6
  if (month >= 5 && month <= 7) return "summer";
  if (month === 11 || month <= 1) return "winter";
  return "shoulder";
}

/**
 * The departure a tour's list is for (health audit HA-0023): the nearest one
 * open for booking, else the nearest. None — no departures, the season now.
 */
export function packDeparture(
  departures: readonly { starts_on: string; status: string }[] | undefined,
): string | null {
  const list = departures ?? [];
  return (list.find((d) => d.status === "open") ?? list[0])?.starts_on ?? null;
}

/** Noon in Bishkek on a yyyy-MM-dd day: its season whatever the browser's time zone. */
export const bishkekNoon = (day: string) => new Date(`${day}T12:00:00+06:00`);

export type TourForPack = {
  title: string;
  short_description?: string | null;
  duration_hours: number | null;
  categories?: { slug?: string }[] | undefined;
  included: string[];
  description: string | null;
  days: { title: string | null; description: string | null }[];
};

/**
 * The kind of trip and the night from the tour itself: its kinds of tour
 * (catalog categories), then the words of its title and texts. A guess the
 * person can change in the chat.
 */
export function tourPackGuess(
  t: TourForPack,
  now?: Date,
): {
  kind: PackKind;
  season: PackSeason;
  night: PackNight;
} {
  const slugs = new Set((t.categories ?? []).map((c) => c.slug ?? ""));
  const oneDay = !!t.duration_hours && t.duration_hours <= 24;
  const text = [
    t.title,
    t.short_description ?? "",
    ...t.included,
    t.description ?? "",
    ...t.days.flatMap((d) => [d.title ?? "", d.description ?? ""]),
  ]
    .join(" ")
    .toLowerCase();
  const byCategory: PackKind | null = slugs.has("horseback-tours")
    ? "horse"
    : slugs.has("hiking") || slugs.has("mountain-tours") || slugs.has("type-snow")
      ? "hike"
      : slugs.has("road-trips") || slugs.has("type-moto")
        ? "jeep"
        : null;
  /** The title first, then the short description: «Джип-тур» wins over «треккинг» below it. */
  const byWords = (s: string | null | undefined): PackKind | null => {
    const w = (s ?? "").toLowerCase();
    if (/джип|jeep|авто|внедорож|4x4|road ?trip|мото|moto/.test(w)) return "jeep";
    if (/верхом|конн|horse|ат менен/.test(w)) return "horse";
    if (/поход|трек|trek|hik|жөө/.test(w)) return "hike";
    if (oneDay && /экскурс|excursion|city|город|шаар/.test(w)) return "city";
    return null;
  };
  const kind: PackKind =
    byCategory ??
    byWords(t.title) ??
    byWords(t.short_description) ??
    (oneDay && slugs.has("excursions") ? "city" : "jeep");
  const night: PackNight =
    !t.duration_hours || oneDay
      ? "none"
      : /палат|tent|чатыр/.test(text)
        ? "tent"
        : /гостиниц|гостев|отел|hotel|guest ?house|мейманкана/.test(text)
          ? "hotel"
          : "yurt";
  return { kind, season: seasonNow(now), night };
}

/** Pages where the ram stays out of the way (docs/kochkor-helper.md, «Где барашка нет»). */
export function kochkorHiddenOn(pathname: string) {
  const p = stripLang(pathname);
  return (
    /^\/(login|register|forgot-password|reset-password|auth)(\/|$)/.test(p) ||
    /^\/admin(\/|$)/.test(p) ||
    /^\/organizer\/(onboarding|tours\/new|tours\/[^/]+\/edit)(\/|$)/.test(p)
  );
}

/* ---------------- A few words of Kyrgyz (docs/kochkor-helper.md, «Фразы на кыргызском») ---------------- */

/** The phrase in Kyrgyz and how to say it in Latin letters; the meaning is in the dictionary. */
export const PHRASES = [
  { id: "hello", ky: "Саламатсызбы!", lat: "Salamatsyzby!" },
  { id: "hi", ky: "Салам!", lat: "Salam!" },
  { id: "thanks", ky: "Рахмат!", lat: "Rakhmat!" },
  { id: "bigThanks", ky: "Чоң рахмат!", lat: "Chong rakhmat!" },
  { id: "yesNo", ky: "Ооба / Жок", lat: "Ooba / Zhok" },
  { id: "howMuch", ky: "Канча турат?", lat: "Kancha turat?" },
  { id: "sorry", ky: "Кечиресиз", lat: "Kechiresiz" },
  { id: "dontUnderstand", ky: "Мен түшүнбөйм", lat: "Men tüshünböym" },
  { id: "toilet", ky: "Даараткана кайда?", lat: "Daaratkana kayda?" },
  { id: "tasty", ky: "Абдан даамдуу!", lat: "Abdan daamduu!" },
  { id: "welcome", ky: "Кош келиңиз!", lat: "Kosh keliñiz!" },
  { id: "bye", ky: "Жакшы калыңыз!", lat: "Zhakshy kalyñyz!" },
  { id: "kymyz", ky: "Кымыз", lat: "Kymyz" },
  { id: "yurt", ky: "Боз үй", lat: "Boz üy" },
] as const;
export type PhraseId = (typeof PHRASES)[number]["id"];
