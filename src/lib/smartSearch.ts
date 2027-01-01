/*
 * The site's search (docs/search.md): reads what a visitor typed — a place, a
 * kind of trip, how long, how much — and picks the tours for it. One module
 * for the home page's search line and the catalog, so the number on the button
 * is the number the catalog shows.
 *
 * No imports of code on purpose: its tests run in plain Node
 * (e2e/support/smart-search.test.mjs).
 */

/** What the search reads of a tour (a CatalogTour has it all). */
export type SearchTour = {
  id: string;
  title: string;
  short_description?: string | null;
  price_kgs: number;
  duration_hours: number | null;
  /** In the page's language. */
  location_names: readonly string[];
  region_ids: readonly string[];
  category_ids: readonly string[];
  world?: {
    stops: readonly { country_name: string; city_name?: string | null }[];
    activities: readonly { name: string }[];
  } | null;
};

/** A row of the reference data with its name in the page's language. */
type RefRow = { id: string; name: string; name_ru: string; name_en: string | null; names: unknown };
export type PlaceRow = RefRow & {
  region_id: string;
  synonyms: readonly string[] | null;
  lat: number | string | null;
  lng: number | string | null;
};
export type KindRow = RefRow & { slug: string };
/** bearing: where the middle of the region lies from Bishkek, in degrees. */
export type RegionInfo = { id: string; bearing: number | null; nearBishkek: boolean };

export type SearchPlace = { id: string; name: string; keys: string[]; bearing: number | null };
/** stems and words: what people call it; names and phrases: the category's own, of one and of several words. */
export type SearchKind = {
  id: string;
  name: string;
  stems: string[];
  words: string[];
  names: string[];
  phrases: string[];
};
/** Money other than som. */
export type Money = "usd" | "eur" | "kzt" | "rub" | "cny";
export type SearchBook = {
  places: SearchPlace[];
  kinds: SearchKind[];
  nearBishkek: ReadonlySet<string>;
  /** Som for one dollar, one euro…; null — unknown: a sum in that money is not a filter. */
  rates: Partial<Record<Money, number | null>> | null;
};

/** What was understood, in the order it is shown. */
export type SearchPart =
  | { kind: "place"; place: SearchPlace }
  | { kind: "near" }
  | { kind: "type"; types: SearchKind[] }
  | { kind: "hours"; min: number; max: number; says: HoursSays }
  /** In som; `asked` — as it was said, when in other money. */
  | { kind: "price"; min: number; max: number; asked?: { min: number; max: number; money: Money } };

/** How the duration was said: «на 3 дня», «до 3 дней», «на выходные»… */
export type HoursSays =
  | { as: "days" | "upToDays" | "fromDays" | "upToHours" | "fromHours" | "weeks"; n: number }
  | { as: "daysRange"; n: number; to: number }
  | { as: "weekend" };

export type Understood = {
  parts: SearchPart[];
  /** Words that are none of the above: looked for in the tours' texts. */
  words: string[];
  /** «отдых», «с детьми», «недорого»: the tours that say it come first, the others stay. */
  extra: string[];
  /** Typed with the keyboard left in English and read as Russian. */
  layoutFixed: boolean;
  /** Nothing to search by. */
  empty: boolean;
  /** The query without the price and the duration, for search_tours (docs/i18n.md). */
  serverText: string;
  /** Where the place lies from Bishkek, in degrees; null when there is none. */
  bearing: number | null;
};

export type Found<T> = {
  understood: Understood;
  /** Best first. */
  tours: T[];
  /** false: no tour fits everything, these are the closest (or there are none). */
  exact: boolean;
};

const BISHKEK = { lat: 42.87, lng: 74.59 };
/** Longer than any query: the rest is not read. */
const MAX_QUERY = 200;

/* ---------------- Words ---------------- */

const SIGNS: Record<string, string> = { $: "usd", "€": "eur", "₸": "kzt", "₽": "rub", "¥": "cny" };
/** Stands between two numbers that are not one: «May 10 $500». */
const APART = "|";

/** Lower case, words split by single spaces, a number apart from its unit («4к»). */
const clean = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, "е")
    .replaceAll(APART, " ")
    // «1,5 тыс», «$1.5k»
    .replace(
      /(\d+)[.,](\d{1,2}) ?(?:ты[сщ][а-я]*|миң[а-яөүң]*|thousand|[kк])(?![a-zа-я])/g,
      (_, a, b) => String(Math.round(Number(`${a}.${b}`) * 1000)),
    )
    // «$99.99», «500.00 usd»
    .replace(/([$€₸₽¥] ?\d+)[.,]\d\d(?!\d)/g, "$1")
    .replace(/(\d)[.,]\d\d(?= ?(?:[$€₸₽¥]|usd|eur|dollar|доллар|евро|тенге|руб|сом))/g, "$1")
    // The sign belongs to the number it is written with.
    .replace(/(\d)[\s,;]+(?=(?:us ?)?[$€₸₽¥]\d)/g, `$1 ${APART} `)
    .replace(/(?:\bus *)?([$€₸₽¥])/g, (_, sign) => ` ${SIGNS[sign]} `)
    .replace(/[^a-zа-яөүң0-9|]+/g, " ")
    .replace(/(\d)([a-zа-яөүң])(?!\d)/g, "$1 $2")
    .trim();

/** Kyrgyz letters as people type them on a Russian keyboard. */
const plain = (s: string) => s.replace(/ө/g, "о").replace(/ү/g, "у").replace(/ң/g, "н");
const isWord = (w: string) => w !== "" && w !== APART;
const wordsOf = (s: string) => plain(clean(s)).split(" ").filter(isWord);

const ENDING = /(ами|ями|ого|ому|ыми|ими|ом|ем|ой|ей|ам|ям|ах|ях|ые|ый|ий|ая|ую|[аеиоуыьюя])$/;
/** A Russian word without its case ending: «караколе» → «каракол». */
const stem = (w: string) => (w.length > 3 ? w.replace(ENDING, "") : w);
/** Words of a place's name as one: «Сон-Кулю» → «сонкул», «Оше», «Ошко» → «ош». */
const keyOf = (words: readonly string[]) =>
  words
    .map((w) =>
      w.length === 3
        ? w.replace(/[аеиоуыьюя]$/, "")
        : stem(w.replace(/^([а-я]{1,2}ш)(?:ко|то|тон|тун)$/, "$1")),
    )
    .join("");

/** How many letters differ (Levenshtein); 9 when the lengths are too far apart. */
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 9;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    for (let j = 1; j <= b.length; j++)
      row[j] = Math.min(
        prev[j]! + 1,
        row[j - 1]! + 1,
        prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    prev = row;
  }
  return prev[b.length]!;
}
/** The same word with a slip: none in short ones, two in long ones. */
const near = (a: string, b: string) => {
  const slips = b.length < 5 ? 0 : b.length < 8 ? 1 : 2;
  return a === b || (slips > 0 && distance(a, b) <= slips);
};

/** Words that say nothing about the tour, in the three languages. */
const STOP = new Set(
  (
    "тур туры тура туров турам туре ли на в во к ко по с со и или за для из от до о об под хочу хотим поехать съездить " +
    "куда где что кайда барса болот under where what can per person человека какой какая какие можно есть нибудь рядом около возле недалеко близ вокруг мне нам мы я " +
    "the a an to in on of at for from with and or my me us i we want go is are does there near around close outside " +
    "tour tours trip trips day " +
    "самый самые самая чейин турлар турларды турлары турду турга жана менен боюнча учун жакын жанында эс алуу баруу баргым барам келет чыгуу"
  ).split(" "),
);
/** The country is in every tour. */
const COUNTRY = /^(кыргызстан|киргизи|киргизстан|kyrgyzstan|kirgi[zs])/;
/** How people ask, the ram above all: «сколько стоит», «покажи», «do you have», «канча турат». */
const ASK =
  /^(сколько$|стои|стоят$|цен[аыу]$|покаж|найд|найти$|ищ[уе]|подбер|подобр|посовет|порекоменд|подскаж|расскаж|предлож|нуж(ен|н)|интересует|how$|much$|many$|cost|prices?$|show$|find$|search|look(ing)?$|need$|recommend|suggest|any$|some$|have$|you$|канча|турат$|баа(сы)?$|бар(бы)?$|корсот|издеп$|керек|сунушта)/;
const isStop = (w: string) => STOP.has(w) || COUNTRY.test(w) || ASK.test(w);

/** «Озеро», «город», «lake»: a part of the name next to a place, a word to look for on its own. */
const LANDSCAPE =
  /^(озер|ущел|каньон|город|област|район|долин|сел[оеау]$|lakes?$|gorges?$|canyons?$|valley|city$|town$|region$|village|кол(у|до|го|дун|дор\S*)?$|капчыгай|шаар|облус)/;

/** Asked for cheap: the cheapest first. */
const CHEAP = /^(недорог|дешев|бюджет|эконом|cheap|affordab|budget|арзан)/;
/**
 * What people add to a request: it does not make a tour unfit. One line — one
 * meaning: «с детьми» finds what is said about «ребёнок» and «детский».
 */
const EXTRA: readonly RegExp[] = [
  CHEAP,
  /^(отдых|отдохн|holiday|vacation|relax)/,
  /^(поезд(ка|ку|ки|кой|ок)$|путешеств|путев|travel|journey|adventure|саякат)/,
  /^(прогул|погул|гуля|walks?$)/,
  /^(покат|ката(ть|ни|ем)|езд(а|ы|у|ой)$|rides?$|минуу$|тебуу$)/,
  /^(посмотр|увид|посети|visit|see$|do$|журуш)/,
  /^(дет(и|ей|ям|ьми|ск)|ребен|kids?$|child|балдар|бала$)/,
  /^(сем(ья|ью|ьи|ьей|ейн)|famil)/,
  /^(двоих|двое|вдвоем|троих|трое|втроем|компани|друзь|couples?$|friends?$|two$|three$)/,
  /^(красив|beautiful)/,
  /^(лучш|популярн|интересн|необычн|best$|popular)/,
  /^(активн|active$)/,
  /^автор/,
  /^(индивидуал|private$)/,
  /^(группов|group|guided)/,
  /^(курорт|resort|national$|park$)/,
  /^(лет(о|ом|а|н\S*)$|summer|жай(ында)?$)/,
  /^(весн|spring$)/,
  /^(осен|autumn)/,
  /^(январ|january)/,
  /^(феврал|february)/,
  /^(март|march$)/,
  /^(апрел|april)/,
  /^(ма[йея]$|may$)/,
  /^(июн|june)/,
  /^(июл|july)/,
  /^(август|august)/,
  /^(сентябр|september)/,
  /^(октябр|october)/,
  /^(ноябр|november)/,
  /^(декабр|december)/,
];
const isExtra = (w: string) => EXTRA.some((x) => x.test(w));

/* ---------------- The kinds of trips ---------------- */

const kindWords = (said: Record<string, string>) =>
  Object.fromEntries(
    Object.entries(said).map(([slug, all]) => {
      const list = all.split(" ").map(plain);
      return [
        slug,
        {
          stems: list.filter((w) => !w.startsWith("=")),
          words: list.filter((w) => w.startsWith("=")).map((w) => w.slice(1)),
        },
      ];
    }),
  );

/**
 * What people call each kind of tour, by its category's slug: beginnings of
 * words, and whole words (with «=») where a beginning would catch others. A
 * category's own names are read in a query too (SearchKind.names); a category
 * with another address gets the words its name begins with («Конные туры»).
 */
const KIND_WORDS = kindWords({
  "horseback-tours":
    "лошад конн верхом верхов =конь =коне =коня =коней атчан =ат =атта =атты =атка аттуу horse horseback riding жылкы",
  "road-trips":
    "джип жип машин =авто автомоб автомаш автобус автотур автопут внедорожн jeep offroad =car 4x4 унаа",
  "type-snow": "снег снеж зим лыж горнолыж сноуборд скитур фрирайд ski snow winter кыш лыжа",
  hiking: "поход пеш треккинг трек хайк hik trek walking жоо",
  "mountain-tours":
    "поход треккинг трек восхожд горн =гор =горы =гора =гору =горам =горах =горами =тоого =тоодо mountain trek climb",
  "type-bike": "вело bike cycl bicycl",
  "type-moto": "мото квадро эндуро багги moto atv quad",
  "type-air": "параплан полет летат воздуш учуу paraglid balloon fly",
  lakes: "дайвинг водн ныря рафтинг каяк купан =вода =воды =воде =воду diving rafting kayak swim",
  excursions: "экскурс excursion sightseeing",
});

/**
 * The kinds a word names: the longest match wins («горнолыжный» is snow, not
 * mountains). In a query also half a word («лоша») and the categories' own
 * names; not in a title, where they are often a place («Кашка-Суу»). A short
 * name («суу», water) counts only when it is the whole query.
 */
function kindsOf(
  word: string,
  kinds: readonly SearchKind[],
  where: "title" | "query" | "whole query",
): SearchKind[] {
  const inQuery = where !== "title";
  let best = 0;
  let out: SearchKind[] = [];
  for (const k of kinds) {
    let len = k.words.includes(word) ? word.length : 0;
    for (const s of k.stems) {
      if (word.startsWith(s)) len = Math.max(len, s.length);
      else if (inQuery && word.length >= 4 && s.startsWith(word)) len = Math.max(len, word.length);
    }
    if (inQuery)
      for (const n of k.names)
        if (
          n.length > 3
            ? word.startsWith(n) && word.length - n.length <= 3
            : word === n && where === "whole query"
        )
          len ||= n.length;
    if (!len || len < best) continue;
    if (len > best) out = [];
    best = len;
    out.push(k);
  }
  return out;
}

/* ---------------- The reference data, ready to search ---------------- */

const kyName = (names: unknown) => {
  const ky = (names as { ky?: unknown } | null)?.ky;
  return typeof ky === "string" ? ky : "";
};

/** From Bishkek to a point, clockwise from the north. */
function bearingTo(lat: number, lng: number): number {
  const mid = ((lat + BISHKEK.lat) / 2) * (Math.PI / 180);
  const deg = Math.atan2((lng - BISHKEK.lng) * Math.cos(mid), lat - BISHKEK.lat) * (180 / Math.PI);
  return (deg + 360) % 360;
}

export function searchBook(ref: {
  locations: readonly PlaceRow[];
  categories: readonly KindRow[];
  regions: readonly RegionInfo[];
  rates?: SearchBook["rates"];
}): SearchBook {
  const regions = new Map(ref.regions.map((r) => [r.id, r]));
  return {
    places: ref.locations.map((l) => ({
      id: l.id,
      name: l.name,
      keys: [
        ...new Set(
          [l.name_ru, l.name_en ?? "", kyName(l.names), ...(l.synonyms ?? [])]
            .map((n) => keyOf(wordsOf(n)))
            .filter((k) => k.length > 1),
        ),
      ],
      bearing:
        l.lat !== null && l.lng !== null
          ? bearingTo(Number(l.lat), Number(l.lng))
          : (regions.get(l.region_id)?.bearing ?? null),
    })),
    kinds: ref.categories.map((c) => {
      const own: string[] = [];
      const phrases: string[] = [];
      // «Конные туры» → «конн»; a name of several words («Вокруг света») is not taken apart.
      for (const n of [c.name_ru, c.name_en ?? "", kyName(c.names)]) {
        const words = wordsOf(n);
        const said = words.filter((w) => !isStop(w));
        if (said.length !== 1 || /^(вокруг|around)$/.test(words[0]!)) {
          phrases.push(clean(n));
          continue;
        }
        const s = stem(said[0]!);
        own.push(s.length > 3 ? s : said[0]!);
      }
      const said =
        KIND_WORDS[c.slug] ??
        Object.values(KIND_WORDS).find((k) =>
          own.some((n) => k.words.includes(n) || k.stems.some((s) => n.startsWith(s))),
        );
      return {
        id: c.id,
        name: c.name,
        stems: [],
        words: [],
        ...said,
        names: own,
        phrases: phrases.filter(Boolean),
      };
    }),
    nearBishkek: new Set(ref.regions.filter((r) => r.nearBishkek).map((r) => r.id)),
    rates: ref.rates ?? null,
  };
}

/* ---------------- Reading the query ---------------- */

const LAYOUT = new Map(
  [..."qwertyuiop[]asdfghjkl;'zxcvbnm,.`"].map((c, i) => [
    c,
    "йцукенгшщзхъфывапролджэячсмитьбюё"[i]!,
  ]),
);

const NUM = "(\\d{1,3}(?: \\d{3})+|\\d+)";
const THOUSAND = "(?: (тыс\\S*|тыщ\\S*|т|к|k|thousand|миң\\S*|мин))?";
const UP_TO =
  "(?:до|не больше|не более|максимум|up to|under|below|less than|(?:no|not) (?:more than|over)|at most|max(?:imum)?)";
const CHEAPER = `(?:${UP_TO.slice(3, -1)}|не дороже|дешевле|cheaper than)`;
const FROM = "(?:от|не меньше|не менее|минимум|from|at least)";
const MORE = "(?:больше|более|дольше|свыше|more than|longer than|over)";
const OR = "(?:до|по|или|и|to|or|and)";
const DAY = "(?:дн\\S*|ден\\S*|сут\\S*|days?|к[үу]н\\S*)";
const HOUR = "(?:час\\S*|hours?|саат\\S*)";
const WEEK = "(?:недел\\S*|weeks?|жума\\S*)";
const LASTS = "(?:на |за |for |in )?";
const re = (s: string) => new RegExp(` ${s} `);

const PERSONS = "(?:чел\\S*|взросл\\S*|дет\\S*|people|persons?|adults?|kids|children|киши\\S*)";
const MONTHS =
  "(?:январ|феврал|март|апрел|ма[йяе] |июн|июл|август|сентябр|октябр|ноябр|декабр|january|february|march|april|may |june|july|august|september|october|november|december)";
/** «5 января», «с 5 по 10 июля»: the number of the day. */
const DATE = new RegExp(` (?:(?:с|от|from) )?(?:\\d{1,2} (?:${OR} )?)?\\d{1,2}(?= ${MONTHS})`);
/** «May 10-15», «June 2027»: what stands after the month; the month itself stays. */
const AFTER_MONTH = new RegExp(
  ` (${MONTHS.replace(/ /g, "(?= )")}\\S*)(?: \\d{1,2}(?: ${OR} \\d{1,2})?)?(?:(?: \\${APART})? 20\\d\\d)?(?= )`,
  "g",
);
const NIGHT = "(?:ноч\\S*|nights?|т[үу]н\\S*)";
const NIGHTS = re(`(?:${OR} )?\\d{1,2} ${NIGHT}`);
/** Counted things that are neither money nor time: people and their age. */
const PEOPLE = re(
  `(?:уй б[уү]ло\\S*|үй бүлө\\S*|(?:(?:для|на|до|от|с|for|up to|from) )*(?:\\d{1,2} (?:${OR} )?)?\\d{1,2} (?:${PERSONS}|лет|год\\S*|years?(?: old)?|жаш\\S*))`,
);
const FROM_BISHKEK = re("(?:(?:из|от|с|from) (?:бишкек\\S*|bishkek)|бишкектен)");
const NEAR_BISHKEK = re(
  "(?:(?:рядом с|около|возле|недалеко от|вокруг|под|близ|near|around|close to|outside) (?:бишкек\\S*|bishkek)|бишкек\\S* (?:жанында\\S*|жакын\\S*|айланасында\\S*))",
);
/** «два дня», «two or three days»: the number before a unit, or before another number with one. */
const NUMBER_WORDS: [RegExp, string][] = (
  [
    ["a", "1", ""],
    ["один|одного|одну|one|бир", "1"],
    ["два|две|двух|two|эки", "2"],
    ["три|трех|three|уч|үч", "3"],
    ["четыре|four|төрт|торт", "4"],
    ["пять|five|беш", "5"],
    ["шесть|six|алты", "6"],
    ["семь|seven|жети", "7"],
    ["десять|ten|он", "10"],
  ] as const
).map(([w, n, before = `(?:(?:${OR} )?\\d{1,2} )?`]) => [
  new RegExp(
    ` (?:${w})(?= ${before}(?:${DAY}|${HOUR}|${WEEK}|${NIGHT}|${PERSONS}|тысяч\\S*|thousand|миң\\S*) )`,
    "g",
  ),
  ` ${n}`,
]);
/** «двухдневный», «2-х дневный» → «2 дня». */
const N_DAYS: [RegExp, string][] = (
  [
    ["(\\d{1,2}) (?:х|ти|и) ", "$1"],
    ["двух", 2],
    ["трех", 3],
    ["четырех", 4],
    ["пяти", 5],
    ["шести", 6],
    ["семи", 7],
    ["восьми", 8],
    ["десяти", 10],
  ] as const
).map(([w, n]) => [new RegExp(` ${w}дневн\\S*`, "g"), ` ${n} дня`]);

const DAY_H = 24;
type HoursPart = Extract<SearchPart, { kind: "hours" }>;
const hours = (min: number, max: number, says: HoursSays): HoursPart => ({
  kind: "hours",
  min,
  max,
  says,
});
const between = (from: number, to: number) => [(from - 1) * DAY_H + 1, to * DAY_H] as const;
const daysRange = (n: number, to: number) =>
  n < to ? hours(...between(n, to), { as: "daysRange", n, to }) : null;
const days = (n: number) => hours(...between(n, n), { as: "days", n });
const fromDays = (n: number) => hours(between(n, 0)[0], Infinity, { as: "fromDays", n });

/** Every way to say how long, the more exact first; null — not a duration after all. */
const HOURS: [RegExp, (m: RegExpMatchArray) => HoursPart | null][] = [
  [
    re(`(?:${UP_TO} (\\d{1,2}) ${HOUR}|(\\d{1,2}) ${HOUR} чейин)`),
    (m) => hours(0, Number(m[1] ?? m[2]), { as: "upToHours", n: Number(m[1] ?? m[2]) }),
  ],
  [
    re(`(?:${FROM}|${MORE}) (\\d{1,2}) ${HOUR}`),
    (m) => hours(Number(m[1]), Infinity, { as: "fromHours", n: Number(m[1]) }),
  ],
  [
    re(`${LASTS}(\\d{1,2}) ${HOUR}`),
    (m) => hours(0, Number(m[1]), { as: "upToHours", n: Number(m[1]) }),
  ],
  [
    re(
      `(?:на )?(?:полдня|пол дня|half day|жарым к[үу]н\\S*|(?:несколько|few|several|бир нече) ${HOUR})`,
    ),
    () => hours(0, DAY_H / 4, { as: "upToHours", n: DAY_H / 4 }),
  ],
  [
    re(`(?:${FROM} |${LASTS})(\\d{1,2})(?: ${OR})? (\\d{1,2}) ${DAY}`),
    (m) => daysRange(Number(m[1]), Number(m[2])),
  ],
  [re(`${LASTS}(?:1 )?(?:пару|пара|couple(?: of)?) ${DAY}`), () => daysRange(2, 3)],
  [
    re(`(?:${UP_TO} (\\d{1,2}) ${DAY}|(\\d{1,2}) ${DAY} чейин)`),
    (m) => {
      const n = Number(m[1] ?? m[2]);
      return hours(0, n * DAY_H, { as: "upToDays", n });
    },
  ],
  [re(`${FROM} (\\d{1,2}) ${DAY}`), (m) => fromDays(Number(m[1]))],
  // «Больше 3 дней» is four and more.
  [
    re(`(?:${MORE} (\\d{1,2}) ${DAY}|(\\d{1,2}) ${DAY} (?:к[өо]п\\S*|ашык\\S*))`),
    (m) => fromDays(Number(m[1] ?? m[2]) + 1),
  ],
  [re(`${LASTS}(?:несколько|several|(?:1 |a )?few|бир нече) ${DAY}`), () => fromDays(2)],
  [re(`${LASTS}(\\d{1,2}) ${DAY}`), (m) => days(Number(m[1]))],
  [re(`${LASTS}(\\d{1,2}) ${NIGHT}`), (m) => days(Number(m[1]) + 1)],
  [
    re(
      "(?:однодневн\\S*|на (?:весь |целый |полный )?день|(?:full |whole |all )?day (?:trips?|tours?)|(?:full|whole|all) day)",
    ),
    () => hours(0, DAY_H, { as: "days", n: 1 }),
  ],
  [
    re(
      `(?:на |в |for |on |this )?(?:the |a |1 )?(?:выходн\\S*|weekends?|дем алыш\\S*(?: к[үу]н\\S*)?)`,
    ),
    () => hours(DAY_H / 2 + 1, 2.5 * DAY_H, { as: "weekend" }),
  ],
  [
    // A week is five to eight days.
    re(`${LASTS}(?:(\\d) )?${WEEK}`),
    (m) => {
      const n = Number(m[1] ?? 1) || 1;
      return hours(...between(n * 7 - 2, n * 7 + 1), { as: "weeks", n });
    },
  ],
];

/** What was said, before it is in som: the money is «som» when none was named. */
type Said = { min: number; max: number; money: Money | null };
const digits = (s: string) => Number(s.replace(/ /g, ""));
/** A number with nothing said about it is money when it is round: not a year, not a height. */
const roundSum = (sum: string) =>
  digits(sum) >= 500 && digits(sum) <= 1_000_000 && digits(sum) % 50 === 0;

/** Each money's names next to a number; read() writes them all as «500 usd». */
const MONEY_NAMES: Record<Money, string> = {
  usd: "usd|(?:us )?(?:dollars?|bucks?)|(?:американск\\S* )?долл\\S*(?: сша)?|бакс(?:ов|а|ы)?",
  eur: "eur|euros?|евро(?:го|до|дон|нун)?",
  kzt: "kzt|tenge|те[нң]ге\\S*|тг",
  rub: "rub|ro?ubles?|руб|рубл\\S*",
  cny: "cny|rmb|yuan|юан\\S*",
};
const MONEY = Object.keys(MONEY_NAMES) as Money[];
const isMoney = (s: string | undefined): s is Money => MONEY.includes(s as Money);
/** «500 dollars», «usd 500», «usd 500 usd»; a number with its money is not taken apart: «100 usd 3 …». */
const SUMS_IN_MONEY = MONEY.map((money) => {
  const name = `(?:${MONEY_NAMES[money]})`;
  const sum = `${NUM}${THOUSAND}`;
  return [money, new RegExp(` (?:${sum} ${name}|${name} ${sum}(?: ${name})?)(?= )`, "g")] as const;
});
/** Every sum in other money as «500 usd», whichever side its sign or its name was on. */
const moneyAfter = (s: string) =>
  SUMS_IN_MONEY.reduce(
    (text, [money, sums]) =>
      text.replace(sums, (_, a, a1, b, b1) =>
        ["", digits(a ?? b), a1 ?? b1, money].filter((x) => x !== undefined).join(" "),
      ),
    s,
  );

/** The query in words and numbers: «две тысячи» is «2 тысячи», «$100–200» is «usd 100 по 200». */
function inNumbers(raw: string): string {
  let s = ` ${clean(raw.replace(/(\d[kк]?) *[-–—] *(?=[$€₸₽¥]?\d)/gi, "$1 по "))} `;
  for (const [word, n] of N_DAYS) s = s.replace(word, n);
  // Twice: «два-три дня» has its first number once the second one is a number.
  for (const [word, n] of [...NUMBER_WORDS, ...NUMBER_WORDS]) s = s.replace(word, n);
  // «3000ден 5000ге чейин»: the Kyrgyz endings of a number.
  return s
    .replace(/ (?:no|not) less than /g, " at least ")
    .replace(new RegExp(`(\\d) [дт][еаоө]н(?= (?:(?:${MONEY.join("|")}) )?\\d)`, "g"), "$1 по")
    .replace(/(\d) (?:[гк][еаоө]|[дт][еаоө]н)(?= (?:\d|чейин))/g, "$1");
}
/** Is there a sum in dollars, euros…: the search needs the day's rates for it. */
export function namesOtherMoney(text: string): boolean {
  const s = inNumbers(text.slice(0, MAX_QUERY));
  return SUMS_IN_MONEY.some(([, sums]) => s.search(sums) >= 0);
}

const UNIT = `(сом\\S*|som|kgs|${MONEY.join("|")})`;
/** Distances, heights and dates: not a price. */
const NOT_MONEY =
  "(?:км |km |м |m |метр|met[er]|" +
  "январ|феврал|март|апрел|ма[йяе] |июн|июл|август|сентябр|октябр|ноябр|декабр)";
/** «5000», «5 тысяч сом», «500 usd»: three groups — the number, the thousand, the money. */
const SUM = `${NUM}${THOUSAND}(?: ${UNIT}(?= )|(?! (?:${MONEY.join("|")}|${NOT_MONEY})))`;

const said = (min: number, max: number, unit: string | undefined): Said => ({
  min,
  max,
  money: isMoney(unit) ? unit : null,
});
const amount = (sum: string, thousand: string | undefined, unit: string | undefined) => {
  const n = digits(sum);
  // «до 5» is five thousand som: no tour costs 200.
  return thousand || (n < 200 && !isMoney(unit)) ? n * 1000 : n;
};

/**
 * Every way to say how much. `raw` — the query as typed; `turned` — it is read
 * in the other keyboard layout: a number with nothing said about it was read,
 * and refused, in its own.
 */
const PRICE: [RegExp, (m: RegExpMatchArray, raw: string, turned: boolean) => Said | null][] = [
  [
    re(`((?:${FROM}|с|между|between) )?${NUM}${THOUSAND}(?: ${UNIT})?( ${OR})? ${SUM}(?: чейин)?`),
    (m, _, turned) => {
      const [, from, a, aThousand, aUnit, or, b, bThousand, bUnit] = m;
      // «500 usd 2027»: the second number is about something else.
      if (aUnit && !bUnit && !or) return null;
      const unit = bUnit ?? aUnit;
      // «1–2 тысячи долларов»: the thousand is for both.
      const shared = isMoney(unit) && digits(a!) < digits(b!) ? bThousand : undefined;
      const low = amount(a!, aThousand ?? shared, aUnit ?? unit);
      const high = amount(b!, bThousand, unit);
      const ofMoney =
        (from && or) || aThousand || bThousand || unit || (!turned && roundSum(a!) && roundSum(b!));
      return ofMoney && low < high ? said(low, high, unit) : null;
    },
  ],
  [re(`${CHEAPER} ${SUM}`), (m) => said(0, amount(m[1]!, m[2], m[3]), m[3])],
  [
    re(`${NUM}${THOUSAND}(?: ${UNIT})? (?:чейин|ашпаган|кымбат эмес)`),
    (m) => said(0, amount(m[1]!, m[2], m[3]), m[3]),
  ],
  [re(`(?:${FROM}|${MORE}|дороже) ${SUM}`), (m) => said(amount(m[1]!, m[2], m[3]), Infinity, m[3])],
  [re(`(?:за )?${NUM}${THOUSAND} ${UNIT}`), (m) => said(0, amount(m[1]!, m[2], m[3]), m[3])],
  [
    // «5000», «за 5000», «бюджет 5 тысяч»; «5к» only when written together («на 5 к озеру»).
    re(`(?:(?:за|бюджет\\S*|budget) )*${SUM}`),
    (m, raw, turned) => {
      const [, sum, thousand] = m;
      const isSum = thousand
        ? thousand.length > 1
          ? thousand !== "мин"
          : raw.toLowerCase().includes(sum + thousand)
        : !turned && roundSum(sum!);
      return isSum ? said(0, amount(sum!, thousand, undefined), undefined) : null;
    },
  ],
];

/** In som, other money by the day's rate to the next hundred; null — its rate is unknown. */
function priceIn({ min, max, money }: Said, rates: SearchBook["rates"]): SearchPart | null {
  if (!money) return { kind: "price", min, max };
  const rate = rates?.[money];
  if (!rate) return null;
  return {
    kind: "price",
    min: Math.floor((min * rate) / 100 + 1e-6) * 100,
    max: Math.ceil((max * rate) / 100 - 1e-6) * 100,
    asked: { min, max, money },
  };
}

/**
 * A place in the words: written right, with a Kyrgyz ending («Караколдо»),
 * half-typed (only the last word is), with a slip.
 */
function findPlace(words: readonly string[], book: SearchBook) {
  const same = [
    (key: string, k: string) => key === k,
    (key: string, k: string) => k.length > 4 && key.startsWith(k) && key.length - k.length <= 3,
    (key: string, k: string) => key.length > 3 && k.startsWith(key),
    (key: string, k: string) => key.length > 3 && near(key, k),
  ];
  for (const [i, is] of same.entries())
    for (let n = Math.min(3, words.length); n > 0; n--)
      for (let at = 0; at + n <= words.length; at++) {
        const said = words.slice(at, at + n);
        if (i === 2 && at + n < words.length) continue;
        // A word for a kind of trip or «lake» alone is not a misspelt place.
        if (i > 0 && said.some((w) => kindsOf(w, book.kinds, "query").length)) continue;
        if (i > 0 && said.every((w) => LANDSCAPE.test(w))) continue;
        const key = keyOf(said);
        const place = book.places.find((p) => p.keys.some((k) => is(key, k)));
        if (place) return { place, rest: [...words.slice(0, at), ...words.slice(at + n)] };
      }
  return null;
}

type Read = Omit<Understood, "layoutFixed" | "empty">;

function read(raw: string, book: SearchBook, turned = false): Read {
  let s = moneyAfter(inNumbers(raw));
  /** Cuts out the first place that reads as `part`. */
  const take = <P>(what: RegExp, part: (m: RegExpMatchArray) => P | null) => {
    for (let from = 0; ;) {
      const m = s.slice(from).match(what);
      if (!m) return null;
      const at = from + m.index!;
      const found = part(m);
      if (found) {
        s = `${s.slice(0, at)} ${s.slice(at + m[0].length)}`;
        return found;
      }
      from = at + 1;
    }
  };
  const types = new Set<SearchKind>();
  for (const k of book.kinds)
    for (const name of k.phrases)
      if (s.includes(` ${name} `)) {
        s = s.replace(` ${name} `, " ");
        types.add(k);
      }
  const filters: SearchPart[] = [];
  const isNear = !!take(NEAR_BISHKEK, () => true);
  take(FROM_BISHKEK, () => true);
  take(PEOPLE, () => true);
  take(DATE, () => true);
  for (const [what, part] of HOURS) {
    const found = take(what, part);
    if (!found) continue;
    filters.push(found);
    // «3 дня 2 ночи»
    take(NIGHTS, () => true);
    break;
  }
  let priced = false;
  for (const [what, part] of PRICE) {
    const found = take(what, (m) => part(m, raw, turned));
    if (!found) continue;
    priced = true;
    const inSom = priceIn(found, book.rates);
    if (inSom) filters.push(inSom);
    break;
  }

  const left = s
    .replace(AFTER_MONTH, " $1")
    .split(" ")
    .filter((w) => isWord(w) && !isStop(plain(w)));
  const asked = left.filter((w) => !isExtra(plain(w)));
  let words = asked.map(plain);
  const extra = left.map(plain).filter(isExtra);
  const parts: SearchPart[] = [];
  let bearing: number | null = null;
  const hit = findPlace(words, book);
  if (hit) {
    words = hit.rest.filter((w) => !LANDSCAPE.test(w));
    extra.push(...hit.rest.filter((w) => LANDSCAPE.test(w)));
    bearing = hit.place.bearing;
    parts.push({ kind: "place", place: hit.place });
  }
  if (isNear) {
    bearing ??= 0;
    parts.push({ kind: "near" });
  }

  // «Кашка-Суу»: a name the reference data does not have is one word, not «water».
  const isKind = (w: string) => kindsOf(w, book.kinds, "title").length > 0;
  let rest = ` ${words.join(" ")} `;
  const names: string[] = [];
  for (const [typed] of raw.toLowerCase().matchAll(/[a-zа-яёөүң]+(?:-[a-zа-яёөүң]+)+/g)) {
    const name = wordsOf(typed);
    if (!rest.includes(` ${name.join(" ")} `) || name.some(isKind)) continue;
    rest = rest.replace(` ${name.join(" ")} `, " ");
    names.push(name.join(" "));
  }
  words = rest.split(" ").filter(Boolean);
  const where = words.length === 1 && !names.length ? "whole query" : "query";
  words = words.filter((w) => {
    const named = kindsOf(w, book.kinds, where);
    for (const k of named) types.add(k);
    return !named.length && w.length > 1;
  });
  if (types.size) parts.push({ kind: "type", types: [...types] });

  const whole = !isNear && !priced && !filters.length && asked.length === left.length;
  // «ат», «кар», «Ош»: read here in full, and search_tours finds them inside «Каракол» and «хорошие».
  const short = asked.length === 1 && asked[0]!.length < 4 && !names.length && !words.length;
  return {
    parts: [...parts, ...filters],
    words: [...names, ...words],
    extra,
    serverText: short ? "" : whole ? raw.trim() : (asked.length ? asked : left).join(" "),
    bearing,
  };
}

/** What the visitor means by the text. */
export function understand(text: string, book: SearchBook): Understood {
  const raw = text.slice(0, MAX_QUERY);
  let out = read(raw, book);
  let layoutFixed = false;
  if (!out.parts.length && /[a-z]/i.test(raw) && !/[а-яё]/i.test(raw)) {
    const turned = [...raw.toLowerCase()].map((c) => LAYOUT.get(c) ?? c).join("");
    const again = read(turned, book, true);
    if (again.parts.length) {
      out = again;
      layoutFixed = true;
    }
  }
  const empty = !out.parts.length && !out.words.length && !out.extra.length;
  return { ...out, layoutFixed, empty };
}

/* ---------------- Picking the tours ---------------- */

/** A tour's texts, taken apart once. */
type Texts = {
  title: string;
  titleKey: string;
  titleWords: string[];
  all: string;
  words: string[];
};
const texts = new WeakMap<object, Texts>();
function textsOf(t: SearchTour): Texts {
  const known = texts.get(t);
  if (known) return known;
  const titleWords = wordsOf(t.title);
  const words = wordsOf(
    [
      t.title,
      t.short_description ?? "",
      ...t.location_names,
      ...(t.world?.stops ?? []).flatMap((x) => [x.country_name, x.city_name ?? ""]),
      ...(t.world?.activities ?? []).map((a) => a.name),
    ].join(" "),
  );
  const out = {
    title: ` ${titleWords.join(" ")} `,
    titleKey: keyOf(titleWords),
    titleWords,
    all: ` ${words.join(" ")} `,
    words,
  };
  texts.set(t, out);
  return out;
}

type Test = "words" | "price" | "hours" | "place" | "type";
/** What to give up, one step after another, when no tour fits everything. */
const GIVE_UP: Test[][] = [
  ["words"],
  ["price"],
  ["hours"],
  ["price", "hours"],
  ["place"],
  ["type"],
  ["type", "price", "hours", "words"],
];
/** With only a price or a duration to go by: how many of the nearest to show. */
const NEAREST = 3;

/**
 * The tours for the text, best first. `served` — the ids search_tours found
 * for `serverText` (English and Kyrgyz: it knows the translations), best
 * first; without it the texts are read here.
 */
export function smartSearch<T extends SearchTour>(
  tours: readonly T[],
  text: string,
  book: SearchBook,
  served?: readonly string[] | null,
): Found<T> {
  const understood = understand(text, book);
  if (understood.empty) return { understood, tours: [...tours], exact: true };
  const { parts, extra } = understood;
  const rank = new Map((served ?? []).map((id, i) => [id, i]));
  const typed = wordsOf(text.slice(0, MAX_QUERY)).join(" ");
  // «кар» (snow) is not the beginning of «Каракол»; longer, the last word may be half typed.
  const phrase = ` ${typed}${typed.length < 4 && !understood.words.length ? " " : ""}`;
  const longTitle = typed.split(" ").length > 2;

  /** The tours with a word that begins like this one, else with a slip in it. */
  const hitsOf = (w: string): ReadonlySet<SearchTour> => {
    const s = stem(w);
    const hits = tours.filter((t) =>
      w.includes(" ")
        ? textsOf(t).all.includes(` ${s}`)
        : textsOf(t).words.some((x) => x.startsWith(s)),
    );
    const found =
      hits.length || w.length < 5 || w.includes(" ")
        ? hits
        : // The first letter is seldom the slip: «фототур» is not «мототур».
          tours.filter((t) => textsOf(t).words.some((x) => x[0] === s[0] && near(s, stem(x))));
    return new Set(found);
  };
  const extraHits = extra.map((w) => {
    const same = EXTRA.find((x) => x.test(w));
    return same
      ? new Set<SearchTour>(tours.filter((t) => textsOf(t).words.some((x) => same.test(x))))
      : hitsOf(w);
  });
  let { words } = understood;
  let wordHits = words.map(hitsOf);
  if (!parts.length && !words.length) {
    // Only «с детьми», «прогулка»: the tours that say it, else all of them.
    words = extra.filter((_, i) => extraHits[i]!.size);
    wordHits = extraHits.filter((h) => h.size);
  }
  const cheap = extra.some((w) => CHEAP.test(w));

  const fits: Record<Test, ((t: T) => boolean)[]> = {
    words: words.length ? [(t) => wordHits.every((h) => h.has(t))] : [],
    price: [],
    hours: [],
    place: [],
    type: [],
  };
  for (const p of parts) {
    if (p.kind === "price") fits.price.push((t) => t.price_kgs >= p.min && t.price_kgs <= p.max);
    else if (p.kind === "hours")
      fits.hours.push(
        (t) => t.duration_hours !== null && t.duration_hours >= p.min && t.duration_hours <= p.max,
      );
    else if (p.kind === "near")
      fits.place.push(
        (t) => t.region_ids.length > 0 && t.region_ids.every((id) => book.nearBishkek.has(id)),
      );
    else if (p.kind === "place")
      fits.place.push(
        (t) =>
          t.location_names.includes(p.place.name) ||
          p.place.keys.some((k) => k.length > 3 && textsOf(t).titleKey.includes(k)),
      );
    else fits.type.push((t) => p.types.some((k) => ofKind(t, k, book)));
  }
  const said: Test[] = ["words", "place", "type"];
  const numbers: Test[] = ["price", "hours"];
  const nearTests = parts.some((p) => p.kind === "near") ? fits.place : [];

  const pick = (without: readonly Test[]) => {
    const pass = (t: T, tests: Test[]) =>
      tests.every((k) => without.includes(k) || fits[k].every((f) => f(t)));
    return tours.filter((t) => {
      const own = textsOf(t);
      // A title typed as it is, even when a part of it reads as a filter («за один день»).
      if (longTitle && own.title.includes(`${phrase} `)) return true;
      if (!pass(t, numbers)) return false;
      if (pass(t, said)) return true;
      if (nearTests.some((f) => !f(t))) return false;
      return rank.has(t.id) || own.all.includes(phrase);
    });
  };

  const score = (t: T) => {
    const own = textsOf(t);
    let n = own.title.includes(phrase) ? 10 : 0;
    for (const p of parts) {
      if (p.kind === "place" && p.place.keys.some((k) => own.titleKey.includes(k))) n += 2;
      if (p.kind !== "type") continue;
      if (own.titleWords.some((w) => named(w, p.types, book))) n += 2;
      if (p.types.some((k) => t.category_ids.includes(k.id))) n += 1;
    }
    for (const [i, w] of extra.entries())
      if (own.titleWords.some((x) => x.startsWith(stem(w)))) n += LANDSCAPE.test(w) ? 3 : 1;
      else if (extraHits[i]!.has(t)) n += 0.5;
    return n + words.filter((w) => own.titleWords.some((x) => x.startsWith(stem(w)))).length;
  };
  const last = tours.length + rank.size;
  const best = (a: T, b: T) =>
    (cheap ? a.price_kgs - b.price_kgs : 0) ||
    (rank.get(a.id) ?? last) - (rank.get(b.id) ?? last) ||
    score(b) - score(a) ||
    a.location_names.length - b.location_names.length ||
    a.price_kgs - b.price_kgs;
  /** How far a tour is from the price and the duration asked for. */
  const miss = (t: T) => {
    let n = 0;
    for (const p of parts) {
      if (p.kind !== "price" && p.kind !== "hours") continue;
      const v = p.kind === "price" ? t.price_kgs : (t.duration_hours ?? Infinity);
      if (v > p.max) n += v / p.max - 1;
      else if (v < p.min) n += p.min / Math.max(v, 1) - 1;
    }
    return n;
  };
  const closest = (a: T, b: T) => miss(a) - miss(b) || best(a, b);

  if (!parts.length && !words.length) {
    // Nothing to choose by: the catalog's own order, or what the server found.
    const all = rank.size ? tours.filter((t) => rank.has(t.id)) : [...tours];
    return { understood, tours: rank.size || cheap ? all.sort(best) : all, exact: true };
  }
  const exact = pick([]);
  if (exact.length) return { understood, tours: exact.sort(best), exact: true };
  const used = (Object.keys(fits) as Test[]).filter((k) => fits[k].length);
  if (used.every((k) => numbers.includes(k)))
    return { understood, tours: [...tours].sort(closest).slice(0, NEAREST), exact: false };
  for (const without of GIVE_UP) {
    const kept = used.filter((k) => !without.includes(k));
    if (!kept.length || kept.length === used.length) continue;
    const found = pick(without);
    if (found.length) return { understood, tours: found.sort(closest), exact: false };
  }
  return { understood, tours: [], exact: false };
}

const named = (word: string, types: readonly SearchKind[], book: SearchBook) =>
  kindsOf(word, book.kinds, "title").some((k) => types.includes(k));
const ofKind = (t: SearchTour, kind: SearchKind, book: SearchBook) =>
  t.category_ids.includes(kind.id) || textsOf(t).titleWords.some((w) => named(w, [kind], book));
