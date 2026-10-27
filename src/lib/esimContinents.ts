/*
 * The /esim catalogue by continents (docs/extra.md): countries by the UN
 * geoscheme — Turkey, the Caucasus and the Middle East are in Asia, Russia
 * in Europe, Central America and the Caribbean in North America. Packages
 * for several countries (EUROPE, GLOBAL…) and unknown codes go to «regions».
 */

export const CONTINENTS = [
  "asia",
  "europe",
  "africa",
  "northAmerica",
  "southAmerica",
  "oceania",
  "regions",
] as const;

export type Continent = (typeof CONTINENTS)[number];

const COUNTRIES: Record<Exclude<Continent, "regions">, string> = {
  asia:
    "AF AM AZ BH BD BT BN KH CN CY GE HK IN ID IR IQ IL JP JO KZ KW KG LA LB MO MY MV MN MM NP " +
    "KP OM PK PS PH QA SA SG KR LK SY TW TJ TH TL TR TM AE UZ VN YE",
  europe:
    "AX AL AD AT BY BE BA BG HR CZ DK EE FO FI FR DE GI GR GG VA HU IS IE IM IT JE XK LV LI LT " +
    "LU MT MD MC ME NL MK NO PL PT RO RU SM RS SK SI ES SJ SE CH UA GB",
  africa:
    "DZ AO BJ BW BF BI CV CM CF TD KM CG CD CI DJ EG GQ ER SZ ET GA GM GH GN GW KE LS LR LY MG " +
    "MW ML MR MU YT MA MZ NA NE NG RE RW SH ST SN SC SL SO ZA SS SD TZ TG TN UG EH ZM ZW",
  northAmerica:
    "AI AG AW BS BB BZ BM BQ VG CA KY CR CU CW DM DO SV GL GD GP GT HT HN JM MQ MX MS NI PA PR " +
    "BL KN LC MF PM VC SX TT TC US VI UM",
  southAmerica: "AR BO BR CL CO EC FK GF GY PY PE SR UY VE",
  oceania: "AS AU CK FJ PF GU KI MH FM NR NC NZ NU NF MP PW PG PN WS SB TK TO TV VU WF",
};

const BY_CODE = new Map<string, Continent>(
  Object.entries(COUNTRIES).flatMap(([continent, codes]) =>
    codes.split(" ").map((code) => [code, continent as Continent] as const),
  ),
);

/** «GE» → asia, «FR» → europe, «EUROPE» or an unknown code → regions. */
export const continentOf = (code: string): Continent =>
  BY_CODE.get(code.toUpperCase()) ?? "regions";

export const isContinent = (v: unknown): v is Continent =>
  typeof v === "string" && (CONTINENTS as readonly string[]).includes(v);
