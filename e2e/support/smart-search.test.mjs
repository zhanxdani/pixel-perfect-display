// The site's search (src/lib/smartSearch.ts, docs/search.md) on a small catalog of its own:
//   node --test e2e/support/smart-search.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { namesOtherMoney, searchBook, smartSearch, understand } from "../../src/lib/smartSearch.ts";

const place = (id, region, name_ru, name_en, ky, synonyms, lat = null, lng = null) => ({
  id,
  region_id: region,
  name: name_ru,
  name_ru,
  name_en,
  names: ky ? { ky } : {},
  synonyms,
  lat,
  lng,
});
const LOCATIONS = [
  place("ala", "chuy", "Ала-Арча", "Ala-Archa", null, ["Alaarcha"], 42.56, 74.48),
  place("bish", "city", "Бишкек", "Bishkek", null, [], 42.87, 74.59),
  place("issyk", "ik", "Иссык-Куль", "Issyk-Kul", "Ысык-Көл", ["Lake Issyk-Kul"], 42.65, 77.08),
  place("kara", "ik", "Каракол", "Karakol", null, ["Przhevalsk"], 42.49, 78.39),
  place("son", "naryn", "Сон-Куль", "Son-Kul", "Соң-Көл", ["Song-Kol"], 41.83, 75.13),
  place("osh", "osh", "Ош", "Osh", null, ["Osh city"]),
  place("skazka", "ik", "Сказка (каньон)", "Fairy Tale Canyon", null, ["Каньон Сказка"]),
];
const REGIONS = [
  { id: "chuy", bearing: 100, nearBishkek: true },
  { id: "city", bearing: 0, nearBishkek: true },
  { id: "ik", bearing: 97, nearBishkek: false },
  { id: "naryn", bearing: 150, nearBishkek: false },
  { id: "osh", bearing: 212, nearBishkek: false },
];
const kind = (slug, name_ru, name_en) => ({
  id: slug,
  slug,
  name: name_ru,
  name_ru,
  name_en,
  names: {},
});
const KINDS = [
  kind("hiking", "Пешие", "Hiking"),
  kind("mountain-tours", "Горы", "Mountains"),
  kind("horseback-tours", "Лошади", "Horses"),
  kind("road-trips", "Авто", "Road trips"),
  kind("type-snow", "Снег", "Snow"),
  kind("type-air", "Воздух", "Air"),
];
const tour = (id, title, price, hours, category, places, more = {}) => ({
  id,
  title,
  short_description: more.text ?? null,
  price_kgs: price,
  duration_hours: hours,
  category_ids: [category],
  location_names: places.map((p) => LOCATIONS.find((l) => l.id === p).name_ru),
  region_ids: [...new Set(places.map((p) => LOCATIONS.find((l) => l.id === p).region_id))],
  world: more.world ?? null,
});
const TOURS = [
  tour("walk", "Прогулка по ущелью Ала-Арча", 2500, 6, "hiking", ["ala"]),
  tour("peak", "Вершина Учитель", 9000, 48, "mountain-tours", ["ala"]),
  tour("son", "Конный тур к озеру Сон-Куль", 25000, 72, "horseback-tours", ["son"]),
  tour("ski", "Горнолыжный тур в Каракол", 8700, 72, "type-snow", ["kara"]),
  tour("fly", "Полёты на параплане", 7000, 8, "type-air", ["kara", "issyk"]),
  tour("jeep", "Джип-тур по Кыргызстану", 60000, 120, "road-trips", ["son", "kara", "skazka"]),
  tour("canyon", "Каньоны южного берега", 4000, 12, "road-trips", ["skazka", "issyk"], {
    text: "Хорошие виды и купание",
  }),
  tour("winter", "Зимняя сказка", 1500, 10, "type-snow", ["bish"]),
  tour("turkey", "Море и солнце", 90000, 168, "world", [], {
    world: {
      stops: [{ country_name: "Турция", city_name: "Анталья" }],
      activities: [{ name: "Пляж" }],
    },
  }),
];
const book = searchBook({ locations: LOCATIONS, categories: KINDS, regions: REGIONS });
const find = (q, served) => {
  const r = smartSearch(TOURS, q, book, served);
  return { ids: r.tours.map((t) => t.id), exact: r.exact };
};
const all = (q, ids) => assert.deepEqual(find(q), { ids, exact: true }, q);

test("a place: as written, in another case, with a slip, in Latin, in Kyrgyz", () => {
  for (const q of ["Каракол", "в Караколе", "каркол", "karakol", "Przhevalsk"])
    assert.deepEqual(find(q).ids.sort(), ["fly", "jeep", "ski"], q);
  for (const q of ["Иссык-Куль", "исык куль", "issyk kul", "ысык-көл"])
    assert.deepEqual(find(q).ids.sort(), ["canyon", "fly"], q);
});

test("the keyboard left in English: the words are read as Russian, and it says so", () => {
  assert.deepEqual(find("rfhfrjk").ids, find("каракол").ids);
  assert.equal(understand("rfhfrjk", book).layoutFixed, true);
  assert.equal(understand("karakol", book).layoutFixed, false);
});

test("a short name is not looked for inside other words", () => {
  // «хорошие», «лошади» hold «ош»; no tour goes to Osh.
  assert.deepEqual(find("ош"), { ids: [], exact: false });
  assert.equal(understand("в Оше", book).parts[0].place.name, "Ош");
});

test("a kind of trip in the visitor's words, whatever the category is called", () => {
  all("на лошадях", ["son"]);
  all("верхом", ["son"]);
  all("параплан", ["fly"]);
  assert.deepEqual(find("поход в горы").ids.sort(), ["peak", "walk"]);
  // A category's own name in a title is a place's name more often («Кашка-Суу», суу — water).
  const suu = tour("suu", "Кашка-Суу", 1500, 5, "hiking", ["ala"]);
  const water = { ...kind("lakes", "Вода", "Water"), names: { ky: "Суу" } };
  const wet = searchBook({ locations: LOCATIONS, categories: [...KINDS, water], regions: REGIONS });
  assert.equal(understand("суу", wet).parts[0].kind, "type");
  assert.deepEqual(smartSearch([suu], "дайвинг", wet).tours, []);
  // «горнолыжный» is snow, not mountains.
  assert.deepEqual(find("горнолыжный").ids.sort(), ["ski", "winter"]);
});

test("a category under another address is known by its name", () => {
  const horses = kind("horse-tours", "Конные туры", "Horse tours");
  const renamed = searchBook({ locations: LOCATIONS, categories: [horses], regions: REGIONS });
  const t = tour("h", "К озеру", 6000, 8, "horse-tours", ["son"]);
  assert.deepEqual(smartSearch([t], "на лошадях", renamed).tours, [t]);
  assert.equal(smartSearch([t], "на лошадях", renamed).exact, true);
});

test("how long", () => {
  all("на 5 дней", ["jeep"]);
  all("3 дня на лошадях", ["son"]);
  assert.deepEqual(find("на 1 день").ids.sort(), ["canyon", "fly", "walk", "winter"]);
  assert.deepEqual(find("на один день").ids, find("на 1 день").ids);
  // Nothing that short: the nearest, no more than three.
  assert.deepEqual(find("до 4 часов"), { ids: ["walk", "fly", "winter"], exact: false });
  all("на выходные", ["peak"]);
  assert.deepEqual(find("на неделю").ids.sort(), ["jeep", "turkey"]);
});

test("how much", () => {
  assert.deepEqual(find("до 4000").ids.sort(), ["canyon", "walk", "winter"]);
  for (const q of ["до 4 тысяч", "до 4к", "дешевле 4 000 сом", "4000 сом"])
    assert.deepEqual(find(q).ids, find("до 4000").ids, q);
  assert.deepEqual(find("от 50000").ids.sort(), ["jeep", "turkey"]);
});

test("people and ages are not a price; neither is a distance, in any keyboard layout", () => {
  for (const q of [
    "до 10 человек",
    "для 4 взрослых",
    "с 7 лет",
    "1000 m",
    "5000 км",
    "поход 1000 м",
  ])
    assert.ok(
      understand(q, book).parts.every((p) => p.kind !== "price"),
      q,
    );
  assert.equal(understand("1000 m", book).layoutFixed, false);
  // A price typed with the keyboard left in English is still read.
  assert.deepEqual(understand("lj 5 nsczx", book).parts, understand("до 5 тысяч", book).parts);
  assert.equal(understand("lj 5 nsczx", book).layoutFixed, true);
});

const LISTS = { locations: LOCATIONS, categories: KINDS, regions: REGIONS };
const rated = searchBook({
  ...LISTS,
  rates: { usd: 87.45, eur: 95, kzt: 0.17, rub: 1.1, cny: null },
});
const priceOf = (q, b = rated) => understand(q, b).parts.find((p) => p.kind === "price");

test("a price in dollars, euros, tenge or rubles becomes som by the day's rate", () => {
  const to = (max, asked) => ({ kind: "price", min: 0, max, asked: { min: 0, ...asked } });
  // Up to the next hundred som, so that 43 725 is not cut off.
  const usd500 = to(43_800, { max: 500, money: "usd" });
  for (const q of [
    "under $500",
    "$500",
    "500$",
    "US$500",
    "up to 500 usd",
    "500 usd",
    "less than 500 dollars",
    "500 dollars",
    "до $500",
    "до 500 долларов",
    "за 500 долларов",
    "500 долларга чейин",
    "under $500 in may",
    "under $500 per person",
  ]) {
    assert.deepEqual(priceOf(q), usd500, q);
    assert.equal(understand(q, rated).layoutFixed, false, q);
  }
  assert.deepEqual(priceOf("€100"), to(9500, { max: 100, money: "eur" }));
  assert.deepEqual(priceOf("до 100 евро"), to(9500, { max: 100, money: "eur" }));
  assert.deepEqual(priceOf("under $1,500"), to(131_200, { max: 1500, money: "usd" }));
  assert.deepEqual(priceOf("до 2 тысяч долларов"), to(174_900, { max: 2000, money: "usd" }));
  for (const q of ["до 50000 тенге", "50 000 ₸", "50000 tenge"])
    assert.deepEqual(priceOf(q), to(8500, { max: 50_000, money: "kzt" }), q);
  for (const q of ["5000 rub", "5000 ₽", "до 5000 рублей", "5000 руб"])
    assert.deepEqual(priceOf(q), to(5500, { max: 5000, money: "rub" }), q);
});

test("from and between, in other money", () => {
  assert.deepEqual(priceOf("from $500"), {
    kind: "price",
    min: 43_700,
    max: Infinity,
    asked: { min: 500, max: Infinity, money: "usd" },
  });
  const range = {
    kind: "price",
    min: 8700,
    max: 17_500,
    asked: { min: 100, max: 200, money: "usd" },
  };
  for (const q of [
    "$100-200",
    "$100–$200",
    "100-200 dollars",
    "от 100 до 200 долларов",
    "from $100 to $200",
  ])
    assert.deepEqual(priceOf(q), range, q);
  // The same dash between sums in som.
  assert.deepEqual(priceOf("500-900 сом"), { kind: "price", min: 500, max: 900 });
  assert.equal(priceOf("2026-2027"), undefined);
});

test("a number beside a sum is not part of it", () => {
  const usd = (max) => ({
    kind: "price",
    min: 0,
    max: Math.ceil((max * 87.45) / 100) * 100,
    asked: { min: 0, max, money: "usd" },
  });
  // The sign belongs to the number it is written with.
  for (const q of [
    "Karakol May 10-15 $500",
    "Karakol May 10 $500",
    "Karakol June 2027, $500",
    "Karakol $500 10 june",
    "Каракол до 500$ 5 мая",
    "Каракол 5 мая до 500$",
  ]) {
    const u = understand(q, rated);
    assert.deepEqual(priceOf(q), usd(500), q);
    assert.deepEqual(
      [u.parts[0].place?.name, u.words.filter((w) => w !== "2027")],
      ["Каракол", []],
      q,
    );
  }
  // A date after a sum in som, too: the day is cut out where it stands.
  for (const q of ["до 5000 сом 5 мая", "5 мая до 5000 сом", "до 5000 сом с 5 по 10 июля"])
    assert.deepEqual(priceOf(q), { kind: "price", min: 0, max: 5000 }, q);
  assert.deepEqual(
    understand("May 10 days", rated).parts.map((p) => p.kind),
    ["hours"],
  );
});

test("money named in other usual ways", () => {
  const max = (q) => [priceOf(q)?.asked?.max, priceOf(q)?.asked?.money, priceOf(q)?.min];
  for (const [q, n, money = "usd"] of [
    ["under 500 US dollars", 500],
    ["1000 us dollars", 1000],
    ["до 500 долл.", 500],
    ["$500 USD", 500],
    ["no more than $500", 500],
    ["$1.5k", 1500],
    ["1,5 тыс долларов", 1500],
    ["$99.99", 99],
    ["500.00 usd", 500],
    ["две тысячи долларов", 2000],
    ["two thousand dollars", 2000],
    ["до 50000 тг", 50_000, "kzt"],
  ]) {
    assert.deepEqual(max(q), [n, money, 0], q);
    assert.deepEqual(understand(q, rated).words, [], q);
    assert.equal(namesOtherMoney(q), true, q);
  }
  assert.equal(priceOf("not less than $500").asked.min, 500);
  assert.deepEqual(priceOf("$2k-3k").asked, { min: 2000, max: 3000, money: "usd" });
  assert.deepEqual(priceOf("5 000,00 сом"), { kind: "price", min: 0, max: 5000 });
  assert.deepEqual(priceOf("до 1,5 тыс"), { kind: "price", min: 0, max: 1500 });
  assert.deepEqual(priceOf("no more than 5000"), { kind: "price", min: 0, max: 5000 });
  // «us» at the end of a word is not the country.
  assert.deepEqual(understand("minibus $100", rated).words, ["minibus"]);
  // A Kyrgyz range: its endings fall off, its numbers stay two.
  for (const q of ["100ден 200 долларга чейин", "$100дөн $200гө чейин"])
    assert.deepEqual(
      [priceOf(q).asked.min, priceOf(q).asked.max, priceOf(q).asked.money],
      [100, 200, "usd"],
      q,
    );
});

test("other money finds tours, next to everything else in the query", () => {
  const found = smartSearch(TOURS, "horse riding under $500", rated);
  assert.deepEqual([found.tours.map((t) => t.id), found.exact], [["son"], true]);
  assert.deepEqual(
    understand("2 days $100", rated).parts.map((p) => p.kind),
    ["hours", "price"],
  );
  assert.equal(understand("Karakol under $100", rated).parts[0].place.name, "Каракол");
  // The words for search_tours are without the price.
  assert.equal(understand("waterfall under $500", rated).serverText, "waterfall");
});

test("other money without its rate is no price: not read as som, and the rest of the query works", () => {
  for (const b of [book, searchBook({ ...LISTS, rates: null })]) {
    for (const q of [
      "under $500",
      "$500",
      "1000 usd",
      "under 1000 dollars",
      "5000 rub",
      "до 1000 долларов",
    ]) {
      assert.deepEqual(understand(q, b).parts, [], q);
      assert.equal(understand(q, b).layoutFixed, false, q);
      assert.equal(understand(q, b).empty, true, q);
    }
    assert.deepEqual(
      smartSearch(TOURS, "horse riding under $100", b).tours.map((t) => t.id),
      ["son"],
    );
  }
  assert.equal(priceOf("до 500 юаней"), undefined);
});

test("only a sum in other money asks for the rates", () => {
  for (const q of ["under $500", "1000 dollars", "до 50000 тенге", "€90", "500 юаней"])
    assert.equal(namesOtherMoney(q), true, q);
  for (const q of [
    "до 5000",
    "5000 сом",
    "евро тур",
    "Европа 2 страны",
    "рубиновое озеро 3 дня",
    "",
  ])
    assert.equal(namesOtherMoney(q), false, q);
});

test("near Bishkek: every place of the tour is near", () => {
  assert.deepEqual(find("рядом с Бишкеком").ids.sort(), ["peak", "walk", "winter"]);
  assert.deepEqual(find("рядом с Бишкеком на 1 день").ids.sort(), ["walk", "winter"]);
});

test("everything together, and the title first", () => {
  all("на лошадях к Сон-Кулю", ["son"]);
  all("Ала-Арча до 3000 сом", ["walk"]);
  assert.equal(find("зимняя сказка").ids[0], "winter");
  assert.equal(find("каракол").ids[0], "ski");
  // The kind asked for before the kind it is filed under.
  const lift = tour("lift", "Над Караколом", 500, 2, "type-snow", ["kara"]);
  assert.equal(smartSearch([lift, ...TOURS], "лыжи в Караколе", book).tours[0].id, "ski");
  // Only mentions winter: after the ones filed under snow.
  const fly = tour("fly2", "Полёты, зимние горы Каракола", 500, 2, "type-air", ["kara"]);
  assert.equal(smartSearch([fly, ...TOURS], "лыжи в Караколе", book).tours[0].id, "ski");
});

test("a whole title is found even when a word of it reads as a filter", () => {
  const t = tour("x", "Каракол за 1 день", 3000, 30, "excursions", ["kara"]);
  assert.equal(smartSearch([...TOURS, t], "Каракол за 1 день", book).tours[0].id, "x");
});

test("abroad: countries, cities and what to do there", () => {
  all("Турция", ["turkey"]);
  all("в турцию на неделю", ["turkey"]);
  all("анталья", ["turkey"]);
  all("пляж", ["turkey"]);
});

test("no such tour: the closest ones, and it says they are not exact", () => {
  assert.deepEqual(find("лыжи до 1000 сом"), { ids: ["winter", "ski"], exact: false });
  assert.deepEqual(find("параплан ош"), { ids: ["fly"], exact: false });
  assert.deepEqual(find("жираф"), { ids: [], exact: false });
});

test("words that say nothing leave the whole catalog", () => {
  assert.equal(find("туры").ids.length, TOURS.length);
  assert.equal(find("  ").ids.length, TOURS.length);
  assert.equal(understand("туры", book).empty, true);
});

test("a half-typed word already finds", () => {
  assert.deepEqual(find("кара").ids.sort(), ["fly", "jeep", "ski"]);
  assert.deepEqual(find("лоша").ids, ["son"]);
});

test("regular expression characters and very long text are only text", () => {
  assert.doesNotThrow(() => find("((((*+?\\"));
  assert.doesNotThrow(() => find("a".repeat(5000)));
});

test("the compass: where the place lies from Bishkek", () => {
  const bearing = (q) => Math.round(understand(q, book).bearing ?? -1);
  assert.equal(bearing("Сон-Куль"), 159);
  assert.equal(bearing("Каракол"), 98);
  // No coordinates: the middle of its region.
  assert.equal(bearing("Ош"), 212);
  assert.equal(bearing("рядом с Бишкеком"), 0);
  assert.equal(bearing("джип"), -1);
});

test("English and Kyrgyz: the numbers are read here, the words go to the server", () => {
  const u = understand("Karakol under 10000 for 3 days", book);
  assert.equal(u.serverText, "karakol");
  assert.deepEqual(u.parts.map((p) => p.kind).sort(), ["hours", "place", "price"]);
  // Nothing to take out: the text goes as typed.
  assert.equal(understand("Issyk-Kul horses", book).serverText, "Issyk-Kul horses");
  assert.equal(understand("one day trip", book).serverText, "");
  assert.equal(understand("near Bishkek", book).serverText, "");
  const k = understand("Каракол 10000 сомго чейин 3 күн", book);
  assert.equal(k.serverText, "каракол");
  assert.deepEqual(k.parts.map((p) => p.kind).sort(), ["hours", "place", "price"]);
  assert.equal(understand("Бишкекке жакын 1 күндүк", book).serverText, "");
});

test("the hints of the search line read in full, in the three languages", () => {
  const reads = (q) => {
    const u = understand(q, book);
    assert.deepEqual(u.words, [], q);
    return u.parts.map((p) => p.kind).join(" ");
  };
  for (const q of ["На лошадях к Сон-Кулю", "Horse riding to Son-Kul", "Соң-Көлгө атчан"])
    assert.equal(reads(q), "place type", q);
  for (const q of [
    "Рядом с Бишкеком на 1 день",
    "Near Bishkek for 1 day",
    "Бишкекке жакын 1 күндүк",
  ])
    assert.equal(reads(q), "near hours", q);
  for (const q of ["Лыжи в Караколе", "Skiing in Karakol", "Караколдо лыжа"])
    assert.equal(reads(q), "place type", q);
  for (const q of ["Джип-тур на 5 дней", "5-day jeep tour", "5 күндүк джип-тур"]) {
    assert.equal(reads(q), "type hours", q);
    assert.equal(understand(q, book).parts[1].says.n, 5, q);
  }
  for (const q of ["Ала-Арча до 3000 сом", "Ala-Archa under 3000 som", "Ала-Арча 3000 сомго чейин"])
    assert.equal(reads(q), "place price", q);
  for (const q of ["Полёт на параплане", "Paragliding", "Парапланда учуу"])
    assert.equal(reads(q), "type", q);
  assert.equal(understand("day trip", book).parts[0].says.n, 1);
  assert.equal(understand("однодневный поход", book).parts[1].says.n, 1);
});

test("what the server found counts too, best first, within the price and the days", () => {
  const ids = (q, served) => smartSearch(TOURS, q, book, served).tours.map((t) => t.id);
  assert.deepEqual(ids("teacher summit", ["peak", "walk"]), ["peak", "walk"]);
  assert.deepEqual(ids("teacher summit under 3000", ["peak", "walk"]), ["walk"]);
});

test("a tour without a duration is not promised for a number of days", () => {
  const t = tour("x", "Без срока", 100, null, "hiking", ["ala"]);
  assert.ok(!smartSearch([...TOURS, t], "на 1 день", book).tours.some((x) => x.id === "x"));
});

/** What the query reads as: «place:Каракол type:Лошади price:3000-5000 hours:49-72 [слова]». */
const reads = (q, b = book) => {
  const u = understand(q, b);
  return [
    ...u.parts.map((p) =>
      p.kind === "place"
        ? `place:${p.place.name}`
        : p.kind === "type"
          ? `type:${p.types.map((k) => k.name).join("+")}`
          : p.kind === "near"
            ? "near"
            : `${p.kind}:${p.min}-${p.max}`,
    ),
    ...(u.words.length ? [`[${u.words.join(",")}]`] : []),
  ].join(" ");
};
const same = (rows) => {
  for (const [q, want] of rows) assert.equal(reads(q), want, q);
};

test("lake, gorge, canyon: words like any other, and part of the name beside a place", () => {
  assert.deepEqual(find("озеро"), { ids: ["son"], exact: true });
  assert.deepEqual(find("ущелье"), { ids: ["walk"], exact: true });
  assert.deepEqual(find("lake", ["son"]), { ids: ["son"], exact: true });
  assert.equal(understand("lakes", book).parts.length, 0);
  same([
    ["озеро Сон-Куль", "place:Сон-Куль"],
    ["каньон Сказка", "place:Сказка (каньон)"],
    ["город Ош", "place:Ош"],
  ]);
  // Not lost in a sentence: nothing near Bishkek is a lake.
  assert.equal(find("озёра рядом с Бишкеком").exact, false);
});

test("a range of prices, and a sum on its own", () => {
  for (const q of [
    "от 3000 до 5000 сом",
    "3000-5000 сом",
    "3000–5000",
    "от 3 до 5 тысяч",
    "from 3000 to 5000 som",
    "between 3000 and 5000",
    "3 000 - 5 000 сом",
    "3000ден 5000ге чейин",
  ])
    assert.equal(reads(q), "price:3000-5000", q);
  for (const q of ["5000", "за 5000", "бюджет 5000", "5 миң", "5000ге чейин", "до 5000 сом"])
    assert.equal(reads(q), "price:0-5000", q);
  assert.deepEqual(find("от 3000 до 5000 сом"), { ids: ["canyon"], exact: true });
  // Heights, years and other numbers are not a sum.
  for (const q of ["до 4400 метров", "пик 7134", "тур 2027", "3000 м"])
    assert.ok(!reads(q).includes("price"), q);
});

test("how long, said in other ways", () => {
  same([
    ["от 3 часов", "hours:3-Infinity"],
    ["больше 3 дней", "hours:73-Infinity"],
    ["более 3 дней", "hours:73-Infinity"],
    ["more than 3 days", "hours:73-Infinity"],
    ["от 3 дней", "hours:49-Infinity"],
    ["на два-три дня", "hours:25-72"],
    ["two or three days", "hours:25-72"],
    ["от 2 до 3 дней", "hours:25-72"],
    ["2-3 дня", "hours:25-72"],
    ["на пару дней", "hours:25-72"],
    ["двухдневный", "hours:25-48"],
    ["трёхдневный", "hours:49-72"],
    ["3-дневный", "hours:49-72"],
    ["на день", "hours:0-24"],
    ["на весь день", "hours:0-24"],
    ["full day tour", "hours:0-24"],
    ["до 3 дней", "hours:0-72"],
  ]);
  all("трёхдневный тур на лошадях", ["son"]);
});

test("words around the request do not make it «not exact»", () => {
  for (const q of [
    "отдых на Сон-Куле",
    "поездка на Сон-Куль",
    "путешествие на Сон-Куль с детьми",
    "что посмотреть на Сон-Куле",
    "недорогой тур на Сон-Куль",
    "Бишкектен Соң-Көлгө",
    "Соң-Көлдө эс алуу",
    "рядом с Сон-Кулем",
    "near Son-Kul",
    "Сон-Куль летом на двоих",
  ]) {
    const r = find(q);
    assert.equal(r.exact, true, q);
    assert.deepEqual(r.ids.sort(), ["jeep", "son"], q);
  }
  // A question is a request too: the ram is asked this way (docs/kochkor-helper.md).
  for (const q of [
    "есть ли туры на Сон-Куль?",
    "сколько стоит тур на Сон-Куль?",
    "какая цена тура на Сон-Куль",
    "покажи туры на Сон-Куль",
    "подберите тур на Сон-Куль",
    "ищу тур на Сон-Куль",
    "how much is a tour to Son-Kul?",
    "are there any tours to Son-Kul?",
    "show me tours to Son-Kul",
    "do you have trips to Son-Kul",
    "Соң-Көлгө тур канча турат?",
    "Соң-Көлгө тур барбы?",
    "Соң-Көлгө турларды көрсөт",
  ]) {
    const r = find(q);
    assert.equal(r.exact, true, q);
    assert.deepEqual(r.ids.sort(), ["jeep", "son"], q);
  }
  for (const q of [
    "покататься на лошадях",
    "катание на лошадях",
    "прогулка на лошадях",
    "верховая езда",
  ])
    all(q, ["son"]);
  all("конный тур по Киргизии", ["son"]);
  all("кататься на лыжах в Караколе", ["ski"]);
  // On its own such a word is looked for, and without a tour that says it nothing is hidden.
  all("прогулка", ["walk"]);
  assert.equal(find("с детьми").ids.length, TOURS.length);
  assert.equal(find("недорого").ids[0], "winter");
});

test("words that only look like a kind of trip or a place", () => {
  assert.equal(reads("авторский тур"), "");
  assert.equal(reads("авторский тур на Сон-Куль"), "place:Сон-Куль");
  assert.equal(reads("автотур"), "type:Авто");
  const water = { ...kind("lakes", "Вода", "Water"), names: { ky: "Суу" } };
  const moto = kind("type-moto", "Мото", "Moto");
  const more = searchBook({
    locations: LOCATIONS,
    categories: [...KINDS, water, moto],
    regions: REGIONS,
  });
  assert.equal(reads("Кашка-Суу", more), "[кашка суу]");
  assert.equal(reads("кашка суу", more), "[кашка,суу]");
  assert.equal(reads("waterfall", more), "[waterfall]");
  const bike = tour("bike", "Мототур", 5000, 8, "type-moto", ["kara"]);
  assert.deepEqual(smartSearch([bike], "фототур", more).tours, []);
  // Issyk-Ata is another place than Issyk-Kul and Cholpon-Ata.
  assert.ok(!reads("Иссык-Ата").includes("place"));
  const ata = tour("ata", "Чолпон-Ата, берег Иссык-Куля", 5000, 8, "hiking", ["issyk"]);
  assert.deepEqual(smartSearch([ata], "Иссык-Ата", book).tours, []);
  // The first words of a place are enough while it is being typed.
  assert.equal(reads("иссык"), "place:Иссык-Куль");
});

test("a category named with several words is found by its name", () => {
  const world = kind("world", "Вокруг света", "Around the world");
  const wide = searchBook({
    locations: LOCATIONS,
    categories: [...KINDS, world],
    regions: REGIONS,
  });
  assert.equal(reads("Вокруг света", wide), "type:Вокруг света");
  assert.equal(reads("around the world on 7 days", wide), "type:Вокруг света hours:145-168");
  assert.deepEqual(
    smartSearch(TOURS, "вокруг света", wide).tours.map((t) => t.id),
    ["turkey"],
  );
});

test("dates, nights, sums in words", () => {
  for (const q of ["с 5 по 10 января", "до 10 января", "10 июля"]) assert.equal(reads(q), "", q);
  same([
    ["2х дневный", "hours:25-48"],
    ["2-х дневный", "hours:25-48"],
    ["3 дня 2 ночи", "hours:49-72"],
    ["3 days 2 nights", "hours:49-72"],
    ["2 ночи", "hours:49-72"],
    ["несколько часов", "hours:0-6"],
    ["жарым күндүк", "hours:0-6"],
    ["пять тысяч", "price:0-5000"],
    ["беш миңге чейин", "price:0-5000"],
    ["10000 сомдон кымбат эмес", "price:0-10000"],
    ["for two people", ""],
    ["эки кишиге", ""],
    ["Ошко", "place:Ош"],
    ["Ошто", "place:Ош"],
  ]);
});

test("a request about children finds what is said about children in other words", () => {
  const camp = tour("camp", "Детский лагерь", 9000, 200, "hiking", ["issyk"]);
  for (const q of ["с детьми", "для детей", "с ребёнком", "балдар менен", "with kids"])
    assert.deepEqual(
      smartSearch([...TOURS, camp], q, book).tours.map((t) => t.id),
      ["camp"],
      q,
    );
});

test("«каньоны Иссык-Куля»: every tour of the lake, the one about canyons first", () => {
  const beach = tour("beach", "Берег Иссык-Куля", 100, 5, "hiking", ["issyk"]);
  const r = smartSearch([beach, ...TOURS], "каньоны Иссык-Куля", book);
  assert.equal(r.exact, true);
  assert.equal(r.tours[0].id, "canyon");
  assert.equal(r.tours.length, 3);
});

test("a name of three words is one name", () => {
  assert.equal(reads("Тургень-Ак-Суу"), "[тургень ак суу]");
});

test("Kyrgyz: «ат», «жип» name the kind; «баруу», «чыгуу» say nothing about the tour", () => {
  for (const q of ["ат менен", "ат", "атта", "ат минүү", "аттуу жүрүш", "ат менен Соң-Көлгө"])
    assert.deepEqual(find(q).ids, ["son"], q);
  for (const q of ["жип менен", "жип тур"])
    assert.deepEqual(find(q).ids.sort(), ["canyon", "jeep"], q);
  assert.equal(reads("тоого чыгуу"), reads("тоого"));
  assert.equal(reads("Соң-Көлгө баруу"), "place:Сон-Куль");
  assert.equal(reads("Ысык-Көлгө баргым келет"), "place:Иссык-Куль");
});

test("the server is not asked for short words alone: it finds them inside other words", () => {
  const snow = { ...kind("type-snow", "Снег", "Snow"), names: { ky: "Кар" } };
  const kyBook = searchBook({
    locations: LOCATIONS,
    categories: [...KINDS.filter((k) => k.slug !== "type-snow"), snow],
    regions: REGIONS,
  });
  for (const q of ["ат менен", "ат", "кар", "Ош", "ski", "ат менен 2 күнгө"])
    assert.equal(understand(q, kyBook).serverText, "", q);
  // A longer word narrows its answer; a word nobody knows is still the server's to find.
  for (const q of ["ат менен Соң-Көлгө", "лыжа", "spa"])
    assert.notEqual(understand(q, kyBook).serverText, "", q);
  // Nor is «Каракол» snow here: a short word that is understood is looked for whole.
  const ids = smartSearch(TOURS, "кар", kyBook).tours.map((t) => t.id);
  assert.deepEqual(ids.sort(), ["ski", "winter"]);
});
