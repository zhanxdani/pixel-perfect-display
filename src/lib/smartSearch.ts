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
/** stems and words: what people call it; names: the category's own names, from the reference data. */
export type SearchKind = {
  id: string;
  name: string;
  stems: string[];
  words: string[];
  names: string[];
};
export type SearchBook = {
  places: SearchPlace[];
  kinds: SearchKind[];
  nearBishkek: ReadonlySet<string>;
};

/** What was understood, in the order it is shown. */
export type SearchPart =
  | { kind: "place"; place: SearchPlace }
  | { kind: "near" }
  | { kind: "type"; types: SearchKind[] }
  | { kind: "hours"; min: number; max: number; says: HoursSays }
  | { kind: "price"; min: number; max: number };

/** How the duration was said: «на 3 дня», «до 3 дней», «на выходные»… */
export type HoursSays =
  | { as: "days" | "upToDays" | "fromDays" | "upToHours" | "weeks"; n: number }
  | { as: "daysRange"; n: number; to: number }
  | { as: "weekend" };

export type Understood = {
  parts: SearchPart[];
  /** Words that are none of the above: looked for in the tours' texts. */
  words: string[];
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

/** Lower case, words split by single spaces, a number apart from its unit («4к»). */
const clean = (s: string) =>
  s
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/\$/g, " usd ")
    .replace(/€/g, " eur ")
    .replace(/[^a-zа-яөүң0-9]+/g, " ")
    .replace(/(\d)([a-zа-яөүң])/g, "$1 $2")
    .trim();

/** Kyrgyz letters as people type them on a Russian keyboard. */
const plain = (s: string) => s.replace(/ө/g, "о").replace(/ү/g, "у").replace(/ң/g, "н");
const wordsOf = (s: string) => plain(clean(s)).split(" ").filter(Boolean);

const ENDING = /(ами|ями|ого|ому|ыми|ими|ом|ем|ой|ей|ам|ям|ах|ях|ые|ый|ий|ая|ую|[аеиоуыьюя])$/;
/** A Russian word without its case ending: «караколе» → «каракол». */
const stem = (w: string) => (w.length > 3 ? w.replace(ENDING, "") : w);
/** Words of a place's name as one: «Сон-Кулю» → «сонкул», «Оше» → «ош». */
const keyOf = (words: readonly string[]) =>
  words.map((w) => (w.length === 3 ? w.replace(/[аеиоуыьюя]$/, "") : stem(w))).join("");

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
    "тур туры тура туров турам туре на в во к ко по с со и или за для из от до хочу хотим поехать съездить " +
    "куда нибудь где озеро озера озеру озере ущелье ущелью ущелья каньон мне нам мы я " +
    "the a an to in on of at for with and or my me us i we want go tour tours trip trips lake gorge " +
    "турлар турду турга жана менен боюнча колу"
  ).split(" "),
);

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
    "лошад конн верхом =конь =коне =коня =коней атчан horse horseback riding жылкы",
  "road-trips": "джип машин авто внедорожн jeep =car 4x4 унаа",
  "type-snow": "снег снеж зим лыж горнолыж сноуборд скитур фрирайд ski snow winter кыш лыжа",
  hiking: "поход пеш треккинг трек хайк hik trek walking жоо",
  "mountain-tours":
    "поход треккинг трек восхожд горн =гор =горы =гора =гору =горам =горах =горами mountain trek climb",
  "type-bike": "вело bike cycl bicycl",
  "type-moto": "мото квадро эндуро багги moto atv quad",
  "type-air": "параплан полет летат воздуш учуу paraglid balloon fly",
  lakes: "дайвинг водн ныря рафтинг каяк купан =вода =воды =воде =воду diving rafting kayak swim",
  excursions: "экскурс excursion sightseeing",
});

/**
 * The kinds a word names: the longest match wins («горнолыжный» is snow, not
 * mountains). In a query also half a word («лоша») and the categories' own
 * names; not in a title, where they are often a place («Кашка-Суу»).
 */
function kindsOf(word: string, kinds: readonly SearchKind[], inQuery: boolean): SearchKind[] {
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
        if (word === n || (n.length > 3 && word.startsWith(n))) len ||= n.length;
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
      // «Конные туры» → «конн»; names of several words («Вокруг света») are not taken apart.
      for (const n of [c.name_ru, c.name_en ?? "", kyName(c.names)]) {
        const said = wordsOf(n).filter((w) => !STOP.has(w));
        if (said.length !== 1) continue;
        const s = stem(said[0]!);
        own.push(s.length > 3 ? s : said[0]!);
      }
      const said =
        KIND_WORDS[c.slug] ??
        Object.values(KIND_WORDS).find((k) =>
          own.some((n) => k.stems.some((s) => n.startsWith(s))),
        );
      return { id: c.id, name: c.name, stems: [], words: [], ...said, names: own };
    }),
    nearBishkek: new Set(ref.regions.filter((r) => r.nearBishkek).map((r) => r.id)),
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
const SOM = "(?:сом\\S*|som|kgs)";
const OTHER_MONEY = "(?!usd|eur|доллар|евро|тенге|руб|dollar|euro|км|km)";
const UP_TO = "(?:до|не больше|не более|максимум|up to|under|below|less than|max)";
const CHEAPER = `(?:${UP_TO.slice(3, -1)}|не дороже|дешевле|cheaper than)`;
const FROM = "(?:от|не меньше|минимум|from|at least|over)";
const DAY = "(?:дн\\S*|ден\\S*|сут\\S*|days?|к[үу]н\\S*)";
const HOUR = "(?:час\\S*|hours?|саат\\S*)";
const WEEK = "(?:недел\\S*|weeks?|жума\\S*)";
const LASTS = "(?:на |за |for |in )?";
const re = (s: string) => new RegExp(` ${s} `);

/** Counted things that are neither money nor time: people and their age. */
const PEOPLE = re(
  "(?:(?:для|на|до|от|с|for|up to|from) )*\\d{1,2} (?:чел\\S*|взросл\\S*|дет\\S*|лет|год\\S*|people|persons?|adults?|kids|children|years?(?: old)?|киши\\S*|жаш\\S*)",
);
const FROM_BISHKEK = re("(?:из|от|с|from) (?:бишкек\\S*|bishkek)");
const NEAR_BISHKEK = re(
  "(?:(?:рядом с|около|возле|недалеко от|вокруг|под|близ|near|around|close to|outside) (?:бишкек\\S*|bishkek)|бишкек\\S* (?:жанында\\S*|жакын\\S*|айланасында\\S*))",
);
const NUMBER_WORDS: [RegExp, string][] = (
  [
    ["один|одного|одну|one|a|бир", "1"],
    ["два|две|двух|two|эки", "2"],
    ["три|трех|three|уч|үч", "3"],
    ["четыре|four|төрт|торт", "4"],
    ["пять|five|беш", "5"],
    ["шесть|six|алты", "6"],
    ["семь|seven|жети", "7"],
  ] as const
).map(([w, n]) => [new RegExp(` (?:${w})(?= (?:${DAY}|${HOUR}|${WEEK}) )`, "g"), ` ${n}`]);

const DAY_H = 24;
type HoursPart = Extract<SearchPart, { kind: "hours" }>;
const hours = (min: number, max: number, says: HoursSays): HoursPart => ({
  kind: "hours",
  min,
  max,
  says,
});
const between = (from: number, to: number) => [(from - 1) * DAY_H + 1, to * DAY_H] as const;

/** Every way to say how long, the more exact first. */
const HOURS: [RegExp, (m: RegExpMatchArray) => HoursPart][] = [
  [
    re(`(?:${UP_TO} (\\d{1,2}) ${HOUR}|${LASTS}(\\d{1,2}) ${HOUR}(?: чейин)?)`),
    (m) => hours(0, Number(m[1] ?? m[2]), { as: "upToHours", n: Number(m[1] ?? m[2]) }),
  ],
  [
    re(`(?:${UP_TO} (\\d{1,2}) ${DAY}|(\\d{1,2}) ${DAY} чейин)`),
    (m) => {
      const n = Number(m[1] ?? m[2]);
      return hours(0, n * DAY_H, { as: "upToDays", n });
    },
  ],
  [
    re(`${FROM} (\\d{1,2}) ${DAY}`),
    (m) => hours(between(Number(m[1]), 0)[0], Infinity, { as: "fromDays", n: Number(m[1]) }),
  ],
  [
    re(`${LASTS}(\\d{1,2}) (\\d{1,2}) ${DAY}`),
    (m) =>
      hours(...between(Number(m[1]), Number(m[2])), {
        as: "daysRange",
        n: Number(m[1]),
        to: Number(m[2]),
      }),
  ],
  [
    re(`${LASTS}(\\d{1,2}) ${DAY}`),
    (m) => hours(...between(Number(m[1]), Number(m[1])), { as: "days", n: Number(m[1]) }),
  ],
  [re("(?:однодневн\\S*|day (?:trips?|tours?))"), () => hours(0, DAY_H, { as: "days", n: 1 })],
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

const som = (digits: string, thousand: string | undefined) => {
  const n = Number(digits.replace(/ /g, ""));
  // «до 5» is five thousand: no tour costs 200 som.
  return thousand || n < 200 ? n * 1000 : n;
};
const PRICE: [RegExp, (n: number) => SearchPart][] = [
  [
    re(`${CHEAPER} ${NUM}${THOUSAND}(?: ${SOM})?`).source + OTHER_MONEY,
    (n: number): SearchPart => ({ kind: "price", min: 0, max: n }),
  ],
  [
    re(`${NUM}${THOUSAND}(?: ${SOM})? (?:чейин|ашпаган)`).source,
    (n: number): SearchPart => ({ kind: "price", min: 0, max: n }),
  ],
  [
    re(`(?:${FROM}|дороже|more than) ${NUM}${THOUSAND}(?: ${SOM})?`).source + OTHER_MONEY,
    (n: number): SearchPart => ({ kind: "price", min: n, max: Infinity }),
  ],
  [
    re(`(?:за )?${NUM}${THOUSAND} ${SOM}`).source,
    (n: number): SearchPart => ({ kind: "price", min: 0, max: n }),
  ],
].map(([source, part]) => [new RegExp(source as string), part as (n: number) => SearchPart]);

/** A place in the words: written right, with a Kyrgyz ending («Караколдо»), half-typed, with a slip. */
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
        // A word for a kind of trip is not a misspelt place.
        if (i > 0 && said.some((w) => kindsOf(w, book.kinds, true).length)) continue;
        const key = keyOf(said);
        const place = book.places.find((p) => p.keys.some((k) => is(key, k)));
        if (place) return { place, rest: [...words.slice(0, at), ...words.slice(at + n)] };
      }
  return null;
}

type Read = Omit<Understood, "layoutFixed" | "empty">;

function read(raw: string, book: SearchBook): Read {
  let s = ` ${clean(raw)} `;
  for (const [word, n] of NUMBER_WORDS) s = s.replace(word, n);
  const take = (what: RegExp) => {
    const m = s.match(what);
    if (m) s = s.replace(m[0], " ");
    return m;
  };
  const filters: SearchPart[] = [];
  const isNear = !!take(NEAR_BISHKEK);
  take(FROM_BISHKEK);
  take(PEOPLE);
  for (const [what, part] of HOURS) {
    const m = take(what);
    if (!m) continue;
    filters.push(part(m));
    break;
  }
  for (const [what, part] of PRICE) {
    const m = take(what);
    if (!m) continue;
    filters.push(part(som(m[1]!, m[2])));
    break;
  }

  const left = s.split(" ").filter((w) => w && !STOP.has(plain(w)));
  let words = left.map(plain);
  const parts: SearchPart[] = [];
  let bearing: number | null = null;
  const hit = findPlace(words, book);
  if (hit) {
    words = hit.rest;
    bearing = hit.place.bearing;
    parts.push({ kind: "place", place: hit.place });
  }
  if (isNear) {
    bearing ??= 0;
    parts.push({ kind: "near" });
  }
  const types = new Set<SearchKind>();
  words = words.filter((w) => {
    const named = kindsOf(w, book.kinds, true);
    for (const k of named) types.add(k);
    return !named.length;
  });
  if (types.size) parts.push({ kind: "type", types: [...types] });

  return {
    parts: [...parts, ...filters],
    words: words.filter((w) => w.length > 1),
    serverText: isNear || filters.length ? left.join(" ") : raw.trim(),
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
    const again = read(turned, book);
    if (again.parts.length) {
      out = again;
      layoutFixed = true;
    }
  }
  return { ...out, layoutFixed, empty: !out.parts.length && !out.words.length };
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
  const { parts, words } = understood;
  const rank = new Map((served ?? []).map((id, i) => [id, i]));
  const phrase = ` ${wordsOf(text.slice(0, MAX_QUERY)).join(" ")}`;
  const longTitle = phrase.trim().split(" ").length > 2;

  // Each word: the tours with a word that begins like it, else with a slip in it.
  const wordHits = words.map((w) => {
    const s = stem(w);
    const hits = tours.filter((t) => textsOf(t).words.some((x) => x.startsWith(s)));
    const found =
      hits.length || w.length < 5
        ? hits
        : tours.filter((t) => textsOf(t).words.some((x) => near(s, stem(x))));
    return new Set<SearchTour>(found);
  });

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
    return n + words.filter((w) => own.titleWords.some((x) => x.startsWith(stem(w)))).length;
  };
  const last = tours.length + rank.size;
  const best = (a: T, b: T) =>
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
  kindsOf(word, book.kinds, false).some((k) => types.includes(k));
const ofKind = (t: SearchTour, kind: SearchKind, book: SearchBook) =>
  t.category_ids.includes(kind.id) || textsOf(t).titleWords.some((w) => named(w, [kind], book));
