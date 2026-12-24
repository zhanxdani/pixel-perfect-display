/**
 * The ram helper (docs/kochkor-helper.md): a button in the corner of the site
 * and a chat window. Stage 1 is rules only, no AI: buttons walk through
 * scenarios (pick a tour, what to bring, help, popular, seasons, a person),
 * a typed question opens the matching button or searches the tours. The
 * chat stays for the tab session; the packing ticks stay in the browser.
 * The chat has its own language (the flag at the avatar): the page's one
 * until the person picks another; tours and links follow it.
 */
import * as DropdownMenuPrimitive from "@radix-ui/react-dropdown-menu";
import { departureDate } from "@/lib/departures";
import { useQueryClient } from "@tanstack/react-query";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { ArrowUp, Check, Copy, RotateCcw, Share2, X } from "lucide-react";
import { useEffect, useRef, useState, type CSSProperties, type MouseEvent } from "react";
import { accountPath } from "@/components/account/paths";
import { LANGUAGE_LABELS } from "@/components/LanguageSwitch";
import {
  DropdownMenu,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  dictionary,
  formatDurationIn,
  formatNumberIn,
  isSiteLang,
  localePath,
  refName,
  SITE_LANGS,
  stripLang,
  useLang,
  type Dict,
  type SiteLang,
  loadDictionary,
  useDictionary,
} from "@/i18n";
import { dbErrorMessage } from "@/i18n/errors";
import { track, trackTourCardClick } from "@/lib/analytics";
import { submitTourRequest } from "@/lib/tourDemand";
import { fetchPlaceWeather, formatTemp } from "@/lib/weather";
import type { CatalogPopularity } from "@/lib/catalog";
import { featuredKey, fetchFeatured } from "@/lib/featured";
import { isMiniApp } from "@/lib/tma";
import {
  catalogCategoriesKey,
  catalogKey,
  fetchCatalogCategories,
  fetchCatalogTours,
  fetchTourSearch,
  type CatalogTour,
} from "@/lib/tours";
import { cn } from "@/lib/utils";
import { ApproxPrice } from "@/components/ApproxPrice";
import {
  BUDGETS,
  DURATION_IDS,
  FLOWS,
  FORMATS,
  HELP_IDS,
  PACK_KINDS,
  PACK_NIGHTS,
  PACK_SEASONS,
  PHRASES,
  PLACE_IDS,
  catalogHref,
  detectIntent,
  detectLang,
  kochkorHiddenOn,
  packingList,
  pickTours,
  type Flow,
  type HelpId,
  type Intent,
  type PackKind,
  type PackNight,
  type PackSeason,
  type PlaceId,
} from "./kochkor";
import { CompareTable } from "./CompareTable";
import { useKochkorAvoided } from "./avoid";
import {
  onKochkorRequest,
  takeKochkorRequest,
  type KochkorRequest,
  type KochkorTour,
} from "./open";

/** A placeholder until the owner's own pictures of the ram (docs/kochkor-helper.md). */
const RAM_IMAGE = "/partners/become-partner-ram-360.webp";
const STORE_KEY = "tourricon:kochkor:v1";
const TEASER_KEY = "tourricon:kochkor:teaser";
const MAX_MESSAGES = 80;

type Card = {
  id: string;
  slug: string;
  title: string;
  photo: string | null;
  region: string | null;
  hours: number | null;
  price: number;
};

type Action =
  | { t: "menu" }
  | { t: "flow"; flow: Flow }
  | { t: "tour"; answers: string[] }
  | { t: "pack"; answers: string[]; tour?: KochkorTour }
  | { t: "request"; answers: string[] }
  | { t: "compare"; slugs: string[] }
  | { t: "help"; id: HelpId }
  | { t: "season"; id: PlaceId }
  /** «Вернуть русский» after the ram switched to the language of a typed question. */
  | { t: "lang"; lang: SiteLang };

/** The tour without its departure: the season the person picks is their own. */
const withoutDeparture = ({ departure: _departure, ...tour }: KochkorTour): KochkorTour => tour;

type Chip = { label: string; action: Action };

/** Plain data, so the chat survives a reload of the tab (sessionStorage). */
type Msg = {
  id: number;
  from: "bot" | "user";
  text?: string;
  chips?: Chip[];
  cards?: Card[];
  pack?: { kind: PackKind; season: PackSeason; night: PackNight; tour?: KochkorTour };
  link?: { label: string; href: string };
  /** «Фразы на кыргызском» (PHRASES). */
  phrases?: boolean;
  /** «Сравнить»: the tours side by side (./CompareTable.tsx), by their slugs. */
  compare?: string[];
  /** A small line under the bubble: whose data it is («Погода: MET Norway»). */
  credit?: string;
};
type Reply = Omit<Msg, "id" | "from">;

/**
 * On a phone the catalog and the tour page have their own bar at the bottom;
 * so has a thing's page of «Всё для туристов» (docs/shop.md).
 */
const hasBottomBar = (pathname: string) =>
  /^\/(tours(\/[^/]+)?|shop\/(?!sellers\/)[^/]+\/[^/]+)\/?$/.test(stripLang(pathname));

const isPhone = () =>
  typeof window !== "undefined" && window.matchMedia("(max-width: 767px)").matches;

function readStore(): { msgs: Msg[]; seq: number; lang: SiteLang | null } | null {
  try {
    const raw = window.sessionStorage.getItem(STORE_KEY);
    const v = raw ? (JSON.parse(raw) as { msgs?: unknown; seq?: unknown; lang?: unknown }) : null;
    return v && Array.isArray(v.msgs) && typeof v.seq === "number"
      ? { msgs: v.msgs as Msg[], seq: v.seq, lang: isSiteLang(v.lang) ? v.lang : null }
      : null;
  } catch {
    return null;
  }
}

function toCard(t: CatalogTour): Card {
  return {
    id: t.id,
    slug: t.slug,
    title: t.title,
    photo: t.photos[0] ?? null,
    region: t.region_name,
    hours: t.duration_hours,
    price: t.price_kgs,
  };
}

/** The flag of a chat language (public/flags, from flag-icons, MIT): English is the British one. */
const FLAG_FILES: Record<SiteLang, string> = { ru: "ru", en: "gb", ky: "kg" };

function Flag({ lang, className }: { lang: SiteLang; className?: string }) {
  return (
    <img
      src={`/flags/${FLAG_FILES[lang]}.svg`}
      alt=""
      aria-hidden
      width={20}
      height={20}
      className={cn("block shrink-0 rounded-full object-cover", className)}
    />
  );
}

/** The ram's face, cut from the 3D picture. */
function RamFace({ className }: { className?: string }) {
  return (
    <span
      aria-hidden
      className={cn("block shrink-0 overflow-hidden rounded-full bg-[#FAFBF5]", className)}
      style={{
        backgroundImage: `url(${RAM_IMAGE})`,
        backgroundSize: "230%",
        backgroundPosition: "52% 20%",
        backgroundRepeat: "no-repeat",
      }}
    />
  );
}

export function KochkorHelper() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const pageLang = useLang();
  // The chat's language: the page's one until the person picks another with the flag.
  const [chosenLang, setChosenLang] = useState<SiteLang | null>(null);
  const lang = chosenLang ?? pageLang;
  const dict = useDictionary(lang);
  const t = dict.ram;
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const [mounted, setMounted] = useState(false);
  const avoided = useKochkorAvoided();
  const [open, setOpen] = useState(false);
  const [teaser, setTeaser] = useState(false);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [typing, setTyping] = useState(false);
  const [draft, setDraft] = useState("");
  const seq = useRef(1);
  const busy = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Client only: the Mini App check, storage and the window size are not known on the server.
  useEffect(() => {
    setMounted(true);
    const saved = readStore();
    if (saved) {
      setMsgs(saved.msgs);
      seq.current = saved.seq;
      setChosenLang(saved.lang);
    }
    let seen = false;
    try {
      seen = window.localStorage.getItem(TEASER_KEY) === "1";
    } catch {
      // Storage blocked: the tip may show again.
    }
    if (seen) return;
    const id = window.setTimeout(() => setTeaser(true), 6000);
    return () => window.clearTimeout(id);
  }, []);

  useEffect(() => {
    if (!mounted) return;
    try {
      window.sessionStorage.setItem(
        STORE_KEY,
        JSON.stringify({ msgs: msgs.slice(-MAX_MESSAGES), seq: seq.current, lang: chosenLang }),
      );
    } catch {
      // Storage blocked: the chat lasts until the page is reloaded.
    }
  }, [msgs, mounted, chosenLang]);

  const hideTeaser = () => {
    setTeaser(false);
    try {
      window.localStorage.setItem(TEASER_KEY, "1");
    } catch {
      // Storage blocked.
    }
  };

  /* ---------------- The conversation ---------------- */

  const add = (from: Msg["from"], parts: Reply[]) =>
    setMsgs((m) => [...m, ...parts.map((p) => ({ ...p, from, id: seq.current++ }))]);

  /**
   * Everything the ram says, in one language: the chat's own (sp), or the
   * language of a typed question it switches to (detectLang).
   */
  function speaker(lang: SiteLang) {
    const dict = dictionary(lang);
    const t = dict.ram;

    /* ---------------- Data: loaded on the first question, shared with the catalog ---------------- */

    const loadTours = () =>
      queryClient.ensureQueryData({
        queryKey: catalogKey(lang),
        queryFn: () => fetchCatalogTours(lang),
      });
    const loadCategories = () =>
      queryClient.ensureQueryData({
        queryKey: catalogCategoriesKey,
        queryFn: fetchCatalogCategories,
      });
    const loadPopularity = async (): Promise<CatalogPopularity | undefined> => {
      try {
        const row = await queryClient.ensureQueryData({
          queryKey: featuredKey,
          queryFn: fetchFeatured,
        });
        return { popular: row.popular, likes: new Map(Object.entries(row.likes)) };
      } catch {
        return undefined;
      }
    };

    const menuChips = (): Chip[] =>
      FLOWS
        // Kyrgyz phrases are for guests of the country: not in a Kyrgyz chat.
        .filter((flow) => !(flow === "phrases" && lang === "ky"))
        .map((flow) => ({ label: t.commands[flow], action: { t: "flow", flow } }));
    const backChip: Chip = { label: t.menu, action: { t: "menu" } };
    /** «⚖️ Сравнить» under two or three tours. */
    const compareChips = (cards: Card[]): Chip[] =>
      cards.length >= 2
        ? [{ label: t.compare.button, action: { t: "compare", slugs: cards.map((c) => c.slug) } }]
        : [];

    const catalogBase = localePath(lang, "/tours");

    /** The next question of «Подобрать тур», or the tours once all four are answered. */
    async function tourStep(answers: string[]): Promise<Reply[]> {
      const [category, duration, price, format] = answers;
      const next = (values: { value: string; label: string }[]) =>
        values.map((v) => ({
          label: v.label,
          action: { t: "tour", answers: [...answers, v.value] } as Action,
        }));
      const any = { value: "any", label: t.any };
      if (category === undefined) {
        const [cats, tours] = await Promise.all([loadCategories(), loadTours()]);
        const used = new Set(tours.flatMap((x) => x.category_ids));
        const options = cats
          .filter((c) => used.has(c.id))
          .map((c) => ({ value: c.id, label: refName(lang, c) }));
        return [{ text: t.tour.category, chips: next([...options, any]) }];
      }
      if (duration === undefined)
        return [
          {
            text: t.tour.duration,
            chips: next([
              ...DURATION_IDS.map((id) => ({ value: id, label: dict.catalog.durationChips[id] })),
              any,
            ]),
          },
        ];
      if (price === undefined)
        return [
          {
            text: t.tour.budget,
            chips: next([
              ...BUDGETS.map((b) => ({
                value: String(b),
                label: t.tour.upTo.replace("{price}", formatNumberIn(lang, b)),
              })),
              any,
            ]),
          },
        ];
      if (format === undefined)
        return [
          {
            text: t.tour.format,
            chips: next([...FORMATS.map((f) => ({ value: f, label: t.tour.formats[f] })), any]),
          },
        ];
      const [tours, popularity] = await Promise.all([loadTours(), loadPopularity()]);
      const pick = pickTours(
        tours,
        {
          category: category === "any" ? null : category,
          duration: duration === "any" ? null : (duration as (typeof DURATION_IDS)[number]),
          price: price === "any" ? null : Number(price),
          format: format === "any" ? null : (format as (typeof FORMATS)[number]),
        },
        popularity,
      );
      track("kochkor_result", { flow: "tour", count: pick.list.length, relaxed: pick.relaxed });
      // Nothing exact: the traveller may leave what they look for (docs/kochkor-helper.md).
      const requestChip: Chip = {
        label: t.request.button,
        action: { t: "request", answers: [category, duration, price, format] },
      };
      if (!pick.list.length)
        return [
          {
            text: t.tour.none,
            link: { label: t.tour.catalog, href: catalogBase },
            chips: [requestChip, backChip],
          },
        ];
      return [
        {
          text: pick.relaxed
            ? t.tour.relaxed
            : [
                t.tour.found.replace("{n}", String(pick.list.length)),
                ...(pick.list.length > 3 ? [t.tour.best] : []),
              ].join(" "),
          cards: pick.list.slice(0, 3).map(toCard),
          link: { label: t.tour.all, href: catalogHref(catalogBase, pick.search) },
          chips: [
            ...(pick.relaxed ? [requestChip] : []),
            ...compareChips(pick.list.slice(0, 3).map(toCard)),
            { label: t.commands.pack, action: { t: "flow", flow: "pack" } },
            backChip,
          ],
        },
      ];
    }

    /** The next question of «Что взять с собой», or the list. */
    function packStep(answers: string[], tour?: KochkorTour): Reply[] {
      const [kind, season, night] = answers;
      const next = <V extends string>(values: readonly V[], labels: Record<V, string>) =>
        values.map((v) => ({
          label: labels[v],
          action: { t: "pack", answers: [...answers, v], ...(tour ? { tour } : {}) } as Action,
        }));
      if (kind === undefined) return [{ text: t.pack.kind, chips: next(PACK_KINDS, t.pack.kinds) }];
      if (season === undefined)
        return [{ text: t.pack.season, chips: next(PACK_SEASONS, t.pack.seasons) }];
      if (night === undefined)
        return [{ text: t.pack.night, chips: next(PACK_NIGHTS, t.pack.nights) }];
      track("kochkor_result", { flow: tour ? "tour_pack" : "pack", count: 1, relaxed: false });
      const pack = {
        kind: kind as PackKind,
        season: season as PackSeason,
        night: night as PackNight,
        ...(tour ? { tour } : {}),
      };
      if (!tour) return [{ text: t.pack.ready, pack, chips: [backChip] }];
      return [
        {
          text: (tour.departure ? t.tourPack.readyDeparture : t.tourPack.ready)
            .replace("{date}", tour.departure ? departureDate(lang, tour.departure) : "")
            .replace("{title}", tour.title)
            .replace("{kind}", t.pack.kinds[pack.kind].toLowerCase())
            .replace("{night}", t.pack.nights[pack.night].toLowerCase())
            .replace("{season}", t.pack.seasons[pack.season].toLowerCase()),
          pack,
          chips: [
            // Another season or night: the kind stays, the organizer's items too.
            // The season is the person's own then, not the departure's.
            {
              label: t.tourPack.change,
              action: { t: "pack", answers: [pack.kind], tour: withoutDeparture(tour) },
            },
            backChip,
          ],
        },
      ];
    }

    /** «Оставить запрос»: the month, then the request is saved, without the person. */
    async function requestStep(answers: string[]): Promise<Reply[]> {
      const [category, duration, price, format, month] = answers;
      if (month === undefined) {
        const now = new Date();
        const name = new Intl.DateTimeFormat(
          lang === "en" ? "en-US" : lang === "ky" ? "ky-KG" : "ru-RU",
          {
            month: "long",
          },
        );
        const months = Array.from({ length: 6 }, (_, i) => {
          const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + i, 15));
          const label = name.format(d);
          return {
            value: String(d.getUTCMonth() + 1),
            label: label.charAt(0).toUpperCase() + label.slice(1),
          };
        });
        return [
          {
            text: t.request.month,
            chips: [...months, { value: "any", label: t.request.unknown }].map((m) => ({
              label: m.label,
              action: { t: "request", answers: [...answers, m.value] } as Action,
            })),
          },
        ];
      }
      const none = (v: string | undefined) => (!v || v === "any" ? null : v);
      const saved = await submitTourRequest({
        category: none(category),
        duration: none(duration) as (typeof DURATION_IDS)[number] | null,
        price: none(price) ? Number(price) : null,
        format: none(format) as (typeof FORMATS)[number] | null,
        month: none(month) ? Number(month) : null,
        lang,
      });
      track("kochkor_request", { saved });
      return [{ text: saved ? t.request.done : t.request.limit, chips: [backChip] }];
    }

    async function reply(action: Action): Promise<Reply[]> {
      switch (action.t) {
        case "menu":
          return [{ text: t.again, chips: menuChips() }];
        case "lang":
          return [{ text: dictionary(action.lang).ram.chatLang.switched }];
        case "compare":
          track("kochkor_flow", { flow: "compare" });
          return [{ text: t.compare.title, compare: action.slugs.slice(0, 3), chips: [backChip] }];
        case "tour":
          return tourStep(action.answers);
        case "pack":
          return packStep(action.answers, action.tour);
        case "request":
          return requestStep(action.answers);
        case "help": {
          const link =
            action.id === "cancel"
              ? { label: t.help.links.cancel, href: accountPath(lang, "bookings") }
              : action.id === "organizer"
                ? { label: t.help.links.organizer, href: "/organizer/onboarding" }
                : null;
          return [
            { text: t.help.items[action.id].a, ...(link ? { link } : {}), chips: [backChip] },
          ];
        }
        case "season": {
          const place = t.season.places[action.id];
          // «Погода сейчас» (src/lib/weather.ts): left out when it cannot be read.
          const w = await fetchPlaceWeather(action.id);
          if (!w) return [{ text: place.text, chips: [backChip] }];
          const today = t.weather.today.charAt(0).toUpperCase() + t.weather.today.slice(1);
          return [
            { text: place.text },
            {
              text: `🌡 ${t.weather.now} · ${place.name}: ${formatTemp(w.temp)}°, ${t.weather.kinds[w.kind]}. ${today}: ${formatTemp(w.min)}…${formatTemp(w.max)}°.`,
              credit: t.weather.credit,
              chips: [backChip],
            },
          ];
        }
        case "flow":
          track("kochkor_flow", { flow: action.flow });
          switch (action.flow) {
            case "tour":
              return tourStep([]);
            case "pack":
              return packStep([]);
            case "help":
              return [
                {
                  text: t.help.ask,
                  chips: HELP_IDS.map((id) => ({
                    label: t.help.items[id].q,
                    action: { t: "help", id },
                  })),
                },
              ];
            case "season":
              return [
                {
                  text: t.season.ask,
                  chips: PLACE_IDS.map((id) => ({
                    label: t.season.places[id].name,
                    action: { t: "season", id },
                  })),
                },
              ];
            case "popular": {
              const [tours, popularity] = await Promise.all([loadTours(), loadPopularity()]);
              const pick = pickTours(
                tours,
                { category: null, duration: null, price: null, format: null },
                popularity,
              );
              return [
                {
                  text: t.popular.text,
                  cards: pick.list.slice(0, 3).map(toCard),
                  link: {
                    label: t.popular.all,
                    href: catalogHref(catalogBase, { sort: "popular" }),
                  },
                  chips: [...compareChips(pick.list.slice(0, 3).map(toCard)), backChip],
                },
              ];
            }
            case "human":
              return [
                {
                  text: t.human.text,
                  link: { label: t.human.link, href: `${localePath(lang, "/about")}#contacts` },
                  chips: [backChip],
                },
              ];
            case "phrases":
              return [{ text: t.phrases.intro, phrases: true, chips: [backChip] }];
            case "quiz":
              return [
                {
                  text: t.quizInvite,
                  link: { label: t.quizOpen, href: localePath(lang, "/quiz") },
                  chips: [backChip],
                },
              ];
          }
      }
    }

    /** A typed question: the button it names, its place's season, or a search of the tours. */
    async function answerText(text: string, intent: Intent): Promise<Reply[]> {
      if (intent.kind === "flow") return reply({ t: "flow", flow: intent.flow });
      if (intent.kind === "help") return reply({ t: "help", id: intent.id });
      if (intent.kind === "season") return reply({ t: "season", id: intent.place });
      const tours = await loadTours();
      const byId = new Map(tours.map((x) => [x.id, x]));
      let found: CatalogTour[];
      try {
        found = (await fetchTourSearch(text, lang))
          .map((id) => byId.get(id))
          .filter((x): x is CatalogTour => !!x);
      } catch {
        const q = text.toLowerCase();
        found = tours.filter(
          (x) =>
            x.title.toLowerCase().includes(q) ||
            x.location_names.some((n) => n.toLowerCase().includes(q)),
        );
      }
      if (!found.length) return [{ text: t.search.none, chips: menuChips() }];
      return [
        {
          text: t.search.found.replace("{q}", text),
          cards: found.slice(0, 3).map(toCard),
          link: { label: t.search.all, href: catalogHref(catalogBase, { q: text }) },
          chips: [...compareChips(found.slice(0, 3).map(toCard)), backChip],
        },
      ];
    }

    return { t, menuChips, backChip, reply, packStep, answerText };
  }
  const sp = speaker(lang);

  /** The ram «types» for a moment, then answers; one answer at a time. */
  async function answer(make: () => Promise<Reply[]> | Reply[], s = sp) {
    if (busy.current) return;
    busy.current = true;
    setTyping(true);
    const started = Date.now();
    let parts: Reply[];
    try {
      parts = await make();
    } catch {
      parts = [{ text: s.t.error, chips: [s.backChip] }];
    }
    const wait = 450 - (Date.now() - started);
    if (wait > 0) await new Promise((r) => window.setTimeout(r, wait));
    setTyping(false);
    add("bot", parts);
    busy.current = false;
  }

  const pickChip = (chip: Chip) => {
    if (busy.current) return;
    if (chip.action.t === "lang") return switchLang(chip.action.lang, "back", chip.label);
    if (chip.action.t !== "menu") add("user", [{ text: chip.label }]);
    void answer(() => sp.reply(chip.action));
  };

  const greet = () => void answer(() => [{ text: t.hello, chips: sp.menuChips() }]);

  /**
   * The flag at the avatar: the chat goes on in another language. What was
   * said stays as it was; the ram says so in the new language and offers the
   * menu again, so no button of the old language is left to press.
   */
  const switchLang = (next: SiteLang, how: "flag" | "back" = "flag", label?: string) => {
    if (next === lang || busy.current) return;
    track("kochkor_lang", { from: lang, to: next, how });
    if (label) add("user", [{ text: label }]);
    void speak(next, (s) =>
      answer(() => [{ text: s.t.chatLang.switched, chips: s.menuChips() }], s),
    );
  };

  /** Goes on in another language once its texts are here (src/i18n/index.ts); without them it stays with this one and says so. */
  async function speak(next: SiteLang, then: (s: ReturnType<typeof speaker>) => Promise<void>) {
    busy.current = true;
    const ready = await loadDictionary(next).then(
      () => true,
      () => false,
    );
    busy.current = false;
    if (!ready) {
      return answer(() => [{ text: dbErrorMessage(null, lang, {}), chips: [sp.backChip] }]);
    }
    setChosenLang(next);
    return then(speaker(next));
  }

  const sendText = () => {
    const text = draft.trim();
    if (!text || busy.current) return;
    setDraft("");
    add("user", [{ text }]);
    const intent = detectIntent(text);
    track("kochkor_text", {
      intent: intent.kind === "flow" ? intent.flow : intent.kind,
    });
    // Written in another language: the ram answers in it and says so, with a
    // button back to the language it spoke, named in that language.
    const typed = detectLang(text);
    if (!typed || typed === lang) {
      void answer(() => sp.answerText(text, intent));
      return;
    }
    const from = lang;
    track("kochkor_lang", { from, to: typed, how: "text" });
    const back: Chip = {
      label: dict.ram.chatLang.back,
      action: { t: "lang", lang: from },
    };
    void speak(typed, (s) =>
      answer(async () => {
        const parts = await s.answerText(text, intent);
        const last = parts.at(-1);
        return [
          { text: s.t.chatLang.detected },
          ...parts.slice(0, -1),
          ...(last ? [{ ...last, chips: [...(last.chips ?? []), back] }] : []),
        ];
      }, s),
    );
  };

  const openPanel = () => {
    setOpen(true);
    hideTeaser();
    track("kochkor_open", { lang });
  };
  const closePanel = () => {
    setOpen(false);
    window.setTimeout(() => buttonRef.current?.focus(), 0);
  };
  const restart = () => {
    setMsgs([]);
    seq.current = 1;
    greet();
  };

  /** The tour page asked for its list (./open.ts): open with it, no greeting first. */
  const handleRequest = (r: KochkorRequest) => {
    setOpen(true);
    hideTeaser();
    track("kochkor_open", { lang, from: "tour" });
    add("user", [{ text: t.tourPack.ask.replace("{title}", r.tour.title) }]);
    const { kind, season, night } = r.pack;
    void answer(() => sp.packStep([kind, season, night], r.tour));
  };
  const requestRef = useRef(handleRequest);
  requestRef.current = handleRequest;
  useEffect(() => {
    const take = () => {
      const r = takeKochkorRequest();
      if (r) requestRef.current(r);
    };
    const off = onKochkorRequest(take);
    // A page's effect may have asked before this one subscribed (?pack=1 on load).
    take();
    return off;
  }, []);

  // The greeting the first time the window opens.
  useEffect(() => {
    if (open && msgs.length === 0 && !busy.current && !typing) greet();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  // New messages scroll into view.
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTo({ top: list.scrollHeight, behavior: "smooth" });
  }, [msgs, typing, open]);

  // Open: focus inside, Esc closes; on a phone the page under it does not scroll.
  useEffect(() => {
    if (!open) return;
    panelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      // An open menu (the flag's) closes first: Radix marks that Esc as handled.
      if (e.key === "Escape" && !e.defaultPrevented) closePanel();
    };
    window.addEventListener("keydown", onKey);
    const root = document.documentElement;
    const lock = isPhone();
    if (lock) root.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", onKey);
      if (lock) root.style.overflow = "";
    };
  }, [open]);

  // A link from the chat opened a page: on a phone the window gets out of its way.
  useEffect(() => {
    if (isPhone()) setOpen(false);
  }, [pathname]);

  const go = (e: MouseEvent<HTMLAnchorElement>, href: string) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    e.preventDefault();
    void navigate({ href });
  };

  if (!mounted || isMiniApp() || kochkorHiddenOn(pathname)) return null;
  // A phone: out of the way of the home page's strip of categories (./avoid.ts).
  const stepAside = !open && avoided && isPhone();

  const last = msgs.at(-1);
  // --kochkor-lift: a page with a bar of its own pinned to the bottom of a phone
  // lifts the helper over it (/battle: battle.css, html.has-battle-call).
  const bottom = hasBottomBar(pathname)
    ? "calc(max(var(--tabbar-offset), calc(12px + var(--safe-bottom))) + 76px)"
    : "calc(max(var(--tabbar-offset), calc(16px + var(--safe-bottom))) + var(--kochkor-lift, 0px))";

  return (
    <>
      {stepAside ? null : !open ? (
        <div
          className="fixed right-4 bottom-[var(--kochkor-bottom)] z-[45] flex items-end gap-2 lg:right-6 lg:bottom-6"
          style={{ "--kochkor-bottom": bottom } as CSSProperties}
        >
          {teaser ? (
            <div className="mb-2 hidden items-center gap-1 rounded-[14px] border border-border bg-card py-1.5 pl-3.5 pr-1.5 text-[14px] font-semibold text-foreground shadow-[var(--shadow-card-hover)] sm:flex">
              <button type="button" onClick={openPanel} data-testid="kochkor-teaser">
                {t.teaser}
              </button>
              <button
                type="button"
                aria-label={t.teaserClose}
                onClick={hideTeaser}
                className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          ) : null}
          <button
            ref={buttonRef}
            type="button"
            aria-label={t.open}
            aria-haspopup="dialog"
            onClick={openPanel}
            data-testid="kochkor-button"
            className="press relative h-16 w-16 rounded-full bg-card p-1 shadow-[0_8px_24px_rgba(15,110,116,0.28)] ring-2 ring-primary/70"
          >
            <RamFace className="h-full w-full" />
            <span className="absolute -top-1.5 left-1/2 -translate-x-1/2 rounded-full bg-primary px-1.5 py-px text-[10px] font-bold uppercase tracking-wide text-primary-foreground">
              {t.beta}
            </span>
          </button>
        </div>
      ) : (
        <div
          ref={panelRef}
          role="dialog"
          aria-modal="true"
          aria-label={`${t.name} — ${t.role}`}
          lang={lang}
          tabIndex={-1}
          data-testid="kochkor-panel"
          className="fixed inset-0 z-[60] flex flex-col bg-background outline-none md:inset-auto md:bottom-6 md:right-6 md:h-[min(640px,calc(100vh-112px))] md:w-[400px] md:overflow-hidden md:rounded-[20px] md:border md:border-border md:shadow-[0_24px_64px_rgba(0,0,0,0.18)]"
        >
          <header className="flex items-center gap-3 border-b border-border bg-card px-4 pb-3 pt-[calc(12px+env(safe-area-inset-top))] md:pt-3">
            <div className="relative shrink-0">
              <RamFace className="h-11 w-11 ring-2 ring-primary/40" />
              <ChatLangMenu lang={lang} dict={dict} disabled={typing} onPick={switchLang} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="flex items-center gap-2 text-[16px] font-bold text-foreground">
                {t.name}
                <span className="rounded-full bg-primary/15 px-2 py-px text-[11px] font-bold text-primary">
                  {t.beta}
                </span>
              </p>
              <p className="text-[13px] text-muted-foreground">{t.role}</p>
            </div>
            <button
              type="button"
              aria-label={t.restartChat}
              title={t.restartChat}
              onClick={restart}
              className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary"
            >
              <RotateCcw className="h-[18px] w-[18px]" />
            </button>
            <button
              type="button"
              aria-label={t.close}
              onClick={closePanel}
              className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:bg-secondary"
            >
              <X className="h-5 w-5" />
            </button>
          </header>

          <div
            ref={listRef}
            className="flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4"
            aria-live="polite"
            data-testid="kochkor-messages"
          >
            {msgs.map((m) => (
              <Message
                key={m.id}
                msg={m}
                lang={lang}
                dict={dict}
                active={m === last && !typing}
                onChip={pickChip}
                onLink={go}
              />
            ))}
            {typing ? (
              <div className="flex items-end gap-2" role="status" aria-label={t.typing}>
                <RamFace className="h-7 w-7" />
                <span className="flex gap-1 rounded-[16px] rounded-bl-[6px] bg-secondary px-3.5 py-3">
                  {[0, 150, 300].map((d) => (
                    <span
                      key={d}
                      className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground motion-reduce:animate-none"
                      style={{ animationDelay: `${d}ms` }}
                    />
                  ))}
                </span>
              </div>
            ) : null}
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              sendText();
            }}
            className="border-t border-border bg-card px-3 pb-[calc(10px+env(safe-area-inset-bottom))] pt-2.5"
          >
            <div className="flex items-center gap-2">
              <input
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                placeholder={t.placeholder}
                aria-label={t.placeholder}
                maxLength={200}
                enterKeyHint="send"
                className="h-11 min-w-0 flex-1 rounded-full border border-border bg-background px-4 text-[16px] outline-none focus:border-primary"
              />
              <button
                type="submit"
                aria-label={t.send}
                disabled={!draft.trim() || typing}
                className="press flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground disabled:opacity-40"
              >
                <ArrowUp className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1.5 px-2 text-[12px] text-muted-foreground">{t.hint}</p>
          </form>
        </div>
      )}
    </>
  );
}

/**
 * The flag at the ram's face: the chat's language, and a menu of the three.
 * The menu stays inside the chat window (no portal): the window is a modal
 * dialog, and screen readers do not reach what lies outside it.
 */
function ChatLangMenu({
  lang,
  dict,
  disabled,
  onPick,
}: {
  lang: SiteLang;
  dict: Dict;
  disabled: boolean;
  onPick: (lang: SiteLang) => void;
}) {
  const t = dict.ram.chatLang;
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        disabled={disabled}
        aria-label={t.button.replace("{name}", LANGUAGE_LABELS[lang].name)}
        title={t.menu}
        data-testid="kochkor-lang"
        data-lang={lang}
        className="absolute -bottom-2.5 -right-3 flex h-8 w-8 items-center justify-center rounded-full outline-none focus-visible:outline-2 focus-visible:outline-primary disabled:opacity-60"
      >
        <span className="rounded-full bg-card p-[2px] shadow-[0_1px_4px_rgba(0,0,0,0.3)]">
          <Flag lang={lang} className="h-5 w-5" />
        </span>
      </DropdownMenuTrigger>
      <DropdownMenuPrimitive.Content
        align="start"
        sideOffset={6}
        data-testid="kochkor-lang-menu"
        className="z-[70] min-w-[200px] rounded-[14px] border border-border bg-popover p-1.5 text-popover-foreground shadow-[var(--shadow-card-hover)]"
      >
        <DropdownMenuLabel className="px-2 pb-1 pt-1.5 text-[12px] font-bold uppercase tracking-wide text-muted-foreground">
          {t.menu}
        </DropdownMenuLabel>
        {SITE_LANGS.map((l) => (
          <DropdownMenuItem
            key={l}
            lang={l}
            onSelect={() => onPick(l)}
            data-testid={`kochkor-lang-${l}`}
            className="min-h-10 gap-2.5 rounded-[10px] px-2 text-[15px] font-semibold"
          >
            <Flag lang={l} className="h-5 w-5" />
            <span className="flex-1">{LANGUAGE_LABELS[l].name}</span>
            {l === lang ? <Check className="h-4 w-4 text-primary" aria-hidden /> : null}
          </DropdownMenuItem>
        ))}
      </DropdownMenuPrimitive.Content>
    </DropdownMenu>
  );
}

function Message({
  msg,
  lang,
  dict,
  active,
  onChip,
  onLink,
}: {
  msg: Msg;
  lang: SiteLang;
  dict: Dict;
  active: boolean;
  onChip: (chip: Chip) => void;
  onLink: (e: MouseEvent<HTMLAnchorElement>, href: string) => void;
}) {
  if (msg.from === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[80%] rounded-[16px] rounded-br-[6px] bg-primary px-3.5 py-2.5 text-[15px] text-primary-foreground [overflow-wrap:anywhere]">
          {msg.text}
        </p>
      </div>
    );
  }
  return (
    <div className="flex items-start gap-2">
      <RamFace className="mt-0.5 h-7 w-7" />
      <div className="min-w-0 flex-1 space-y-2">
        {msg.text ? (
          <p className="w-fit max-w-full rounded-[16px] rounded-tl-[6px] bg-secondary px-3.5 py-2.5 text-[15px] leading-snug text-foreground">
            {msg.text}
          </p>
        ) : null}
        {msg.credit ? (
          <p className="-mt-1 pl-1 text-[12px] text-muted-foreground" data-testid="kochkor-credit">
            {msg.credit}
          </p>
        ) : null}
        {msg.cards?.length ? (
          <ul className="space-y-2">
            {msg.cards.map((c, i) => (
              <li key={c.id}>
                <TourMini
                  card={c}
                  lang={lang}
                  price={dict.ram.price}
                  position={i + 1}
                  onLink={onLink}
                />
              </li>
            ))}
          </ul>
        ) : null}
        {msg.pack ? <PackList pack={msg.pack} dict={dict} /> : null}
        {msg.phrases ? <PhraseList dict={dict} latin={lang !== "ru"} /> : null}
        {msg.compare?.length ? (
          <CompareTable slugs={msg.compare} lang={lang} onLink={onLink} />
        ) : null}
        {msg.link ? (
          <a
            href={msg.link.href}
            onClick={(e) => onLink(e, msg.link!.href)}
            className="inline-flex min-h-8 items-center text-[14px] font-semibold text-primary hover:underline"
          >
            {msg.link.label} →
          </a>
        ) : null}
        {active && msg.chips?.length ? (
          <div className="flex flex-wrap gap-2 pt-1" data-testid="kochkor-chips">
            {msg.chips.map((c) => (
              <button
                key={c.label}
                type="button"
                onClick={() => onChip(c)}
                className="press min-h-10 rounded-full border border-primary/45 bg-primary/10 px-3.5 py-2 text-left text-[14px] font-semibold text-primary hover:bg-primary/20"
              >
                {c.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

function TourMini({
  card,
  lang,
  price,
  position,
  onLink,
}: {
  card: Card;
  lang: SiteLang;
  /** «{price} сом». */
  price: string;
  position: number;
  onLink: (e: MouseEvent<HTMLAnchorElement>, href: string) => void;
}) {
  const href = localePath(lang, `/tours/${card.slug}`);
  return (
    <a
      href={href}
      onClick={(e) => {
        trackTourCardClick({ tourId: card.id, source: "kochkor", position });
        onLink(e, href);
      }}
      data-testid="kochkor-tour"
      className="flex gap-3 rounded-[14px] border border-border bg-card p-2 transition-shadow hover:shadow-[var(--shadow-card-hover)]"
    >
      {card.photo ? (
        <img
          src={card.photo}
          alt=""
          loading="lazy"
          className="h-16 w-16 shrink-0 rounded-[10px] object-cover"
        />
      ) : (
        <span className="h-16 w-16 shrink-0 rounded-[10px] bg-secondary" />
      )}
      <span className="min-w-0 py-0.5">
        <span className="line-clamp-2 text-[14px] font-semibold leading-snug text-foreground">
          {card.title}
        </span>
        <span className="mt-0.5 block truncate text-[13px] text-muted-foreground">
          {[card.region, card.hours ? formatDurationIn(lang, card.hours) : null]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <span className="block text-[14px] font-bold text-foreground">
          {price.replace("{price}", formatNumberIn(lang, card.price))}
          <ApproxPrice som={card.price} lang={lang} className="ml-1.5 text-[12px] font-normal" />
        </span>
      </span>
    </a>
  );
}

/** The packing list: the organizer's items first, then the rules; ticks kept in this browser. */
function PackList({ pack, dict }: { pack: NonNullable<Msg["pack"]>; dict: Dict }) {
  const t = dict.ram.pack;
  const key = `tourricon:kochkor:pack:${pack.tour ? `${pack.tour.id}:` : ""}${pack.kind}-${pack.season}-${pack.night}`;
  const groups: { id: string; title: string; items: { id: string; text: string }[] }[] = [
    ...(pack.tour?.extra.length
      ? [
          {
            id: "organizer",
            title: dict.ram.tourPack.fromOrganizer,
            items: pack.tour.extra.map((text, i) => ({ id: `org${i}`, text })),
          },
        ]
      : []),
    ...packingList(pack.kind, pack.season, pack.night).map((g) => ({
      id: g.group,
      title: t.groups[g.group],
      items: g.items.map((i) => ({ id: i, text: t.items[i] })),
    })),
  ];
  const [done, setDone] = useState<Set<string>>(() => {
    try {
      const raw = window.localStorage.getItem(key);
      return new Set(raw ? (JSON.parse(raw) as string[]) : []);
    } catch {
      return new Set();
    }
  });
  const [copied, setCopied] = useState(false);
  const canShare = typeof navigator !== "undefined" && typeof navigator.share === "function";

  const toggle = (item: string) =>
    setDone((d) => {
      const n = new Set(d);
      if (n.has(item)) n.delete(item);
      else n.add(item);
      try {
        window.localStorage.setItem(key, JSON.stringify([...n]));
      } catch {
        // Storage blocked: the ticks last until the page is reloaded.
      }
      return n;
    });

  const title = pack.tour ? `${t.listTitle}: ${pack.tour.title}` : t.listTitle;
  const text = [
    title,
    ...groups.map((g) => `${g.title}:\n${g.items.map((i) => `— ${i.text}`).join("\n")}`),
  ].join("\n\n");

  const share = async () => {
    if (canShare) {
      try {
        await navigator.share({ title, text });
      } catch {
        // Closed or refused: nothing to do.
      }
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      // No clipboard access.
    }
  };

  return (
    <div className="rounded-[14px] border border-border bg-card p-3" data-testid="kochkor-pack">
      {groups.map((g) => (
        <div key={g.id} className="mb-2.5 last:mb-0">
          <p className="mb-1 text-[12px] font-bold uppercase tracking-wide text-muted-foreground">
            {g.title}
          </p>
          <ul className="space-y-0.5">
            {g.items.map((item) => {
              const on = done.has(item.id);
              return (
                <li key={item.id}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    onClick={() => toggle(item.id)}
                    className="flex min-h-9 w-full items-start gap-2.5 rounded-[8px] px-1 py-1 text-left text-[14px] text-foreground hover:bg-secondary"
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex h-[18px] w-[18px] shrink-0 items-center justify-center rounded-[5px] border",
                        on ? "border-primary bg-primary text-primary-foreground" : "border-border",
                      )}
                    >
                      {on ? <Check className="h-3 w-3" /> : null}
                    </span>
                    <span
                      className={cn(
                        "[overflow-wrap:anywhere]",
                        on && "text-muted-foreground line-through",
                      )}
                    >
                      {item.text}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <div className="mt-3 border-t border-border pt-3">
        <button
          type="button"
          onClick={() => void share()}
          className="press inline-flex min-h-9 items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-[13px] font-semibold text-foreground hover:bg-secondary"
        >
          {canShare ? <Share2 className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {canShare ? t.share : copied ? t.copied : t.copy}
        </button>
      </div>
    </div>
  );
}

/** A few words of Kyrgyz: the phrase, how to say it (not on the Russian site), the meaning. */
function PhraseList({ dict, latin }: { dict: Dict; latin: boolean }) {
  const t = dict.ram.phrases;
  return (
    <div className="rounded-[14px] border border-border bg-card p-3" data-testid="kochkor-phrases">
      <ul className="divide-y divide-border">
        {PHRASES.map((p) => (
          <li key={p.id} className="py-2 first:pt-0 last:pb-0">
            <p className="text-[15px] font-bold text-foreground" lang="ky">
              {p.ky}
              {latin ? (
                <span className="ml-2 text-[13px] font-normal italic text-muted-foreground">
                  {p.lat}
                </span>
              ) : null}
            </p>
            <p className="text-[14px] text-muted-foreground">{t.items[p.id]}</p>
          </li>
        ))}
      </ul>
      <p className="mt-3 border-t border-border pt-3 text-[13px] text-foreground">{t.tip}</p>
    </div>
  );
}
