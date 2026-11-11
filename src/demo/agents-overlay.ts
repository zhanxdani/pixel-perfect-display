/*
 * «AI Agents Building» — a demo overlay for recording a video: 18 agents
 * fly over the REAL elements of the current page (sections, headings,
 * photos, buttons, cards, forms) and look like they are assembling it.
 *
 * Pure visualisation: the page's content is never changed, except the
 * «Copy» agent's typing effect, which empties the text nodes of a heading
 * or of the footer's credit and refills them character by character — the
 * same nodes, restored exactly. The build scrolls the whole page down to
 * that credit, then back to the hero (docs/agents-demo.md).
 *
 * Loaded lazily by src/demo/index.ts (?demo=1 or Shift+D); never part of
 * the production bundle. One requestAnimationFrame loop, transforms and
 * opacity only; reads (rects, scroll) happen before writes in every frame.
 *
 * Keys: R — restart, Space — pause, H — hide the real mouse cursor.
 */
import css from "./agents-overlay.css?inline";

export type DemoHandle = {
  start(): void;
  stop(): void;
  toggle(): void;
  restart(): void;
  togglePause(): void;
  destroy(): void;
  readonly running: boolean;
};

/* ------------------------------------------------------------------ */
/* agents                                                              */
/* ------------------------------------------------------------------ */

type Kind =
  | "hero"
  | "section"
  | "heading"
  | "text"
  | "img"
  | "button"
  | "link"
  | "card"
  | "form"
  | "icon"
  | "footer"
  | "grid";

type AgentSpec = {
  name: string;
  color: string;
  /** Preferred element kinds, best first. */
  kinds: Kind[];
  /** The blinking task tag by the frame. */
  tags: string[];
  /** Lines for the event log: the command and what it is for. */
  logs: [cmd: string, why: string][];
};

const ACCENT = "#ff4d1f";

const AGENT_SPECS: AgentSpec[] = [
  {
    name: "Layout",
    color: "#ff8a5c",
    kinds: ["section", "grid", "hero", "card"],
    tags: ["spacing", "align", "flex", "gap 24"],
    logs: [
      ["gap 24px → 32px", "раздвигает карточки, чтобы сетка дышала"],
      ["max-w 1200 → 1240", "подгоняет ширину контейнера под 1440"],
      ["align-items center", "выравнивает блоки по центру оси"],
      ["padding-block 96px", "задаёт вертикальный ритм секций"],
    ],
  },
  {
    name: "Hero",
    color: ACCENT,
    kinds: ["hero", "heading", "img", "button"],
    tags: ["composition", "overlay", "contrast", "focal point"],
    logs: [
      ["set h1 clamp(48px,8vw,120px)", "заголовок масштабируется от телефона до десктопа"],
      ["overlay 0.35 → 0.42", "затемняет фото, чтобы текст читался"],
      ["poster 1920w", "ставит постер видео до его загрузки"],
      ["video autoplay muted", "фон стартует без звука и без клика"],
    ],
  },
  {
    name: "Typography",
    color: "#f472b6",
    kinds: ["heading", "text", "card"],
    tags: ["kerning", "leading", "tracking", "balance"],
    logs: [
      ["letter-spacing −0.02em", "плотнее трекинг у крупных заголовков"],
      ["line-height 1.05", "убирает воздух между строками h1"],
      ["Manrope 800", "самое жирное начертание для акцента"],
      ["text-wrap balance", "выравнивает длину строк заголовка"],
    ],
  },
  {
    name: "Motion",
    color: "#a78bfa",
    kinds: ["card", "img", "button", "section"],
    tags: ["easing", "320ms", "spring", "stagger"],
    logs: [
      ["ease-out 320ms", "мягкое появление без резких стопов"],
      ["reveal-up stagger 60ms", "карточки выезжают одна за другой"],
      ["hero-exit view-timeline", "hero уезжает по мере скролла"],
      ["hover translateY(−2px)", "карточка чуть приподнимается при наведении"],
    ],
  },
  {
    name: "Grid",
    color: "#22d3ee",
    kinds: ["grid", "section", "card"],
    tags: ["12-col", "gap", "grid-cols", "snap"],
    logs: [
      ["grid-cols-4 gap-3", "четыре колонки на десктопе"],
      ["sm:grid-cols-3", "три колонки на планшете"],
      ["aspect 4/3", "одинаковые пропорции превью"],
      ["snap-x mandatory", "карусель останавливается по карточкам"],
    ],
  },
  {
    name: "Copy",
    color: "#fde047",
    kinds: ["heading", "text", "button"],
    tags: ["rewrite", "tone", "headline", "trim"],
    logs: [
      ["rewrite h2", "переписывает подзаголовок короче и яснее"],
      ["trim 2 words", "убирает лишние слова из заголовка"],
      ["keepWords nbsp", "не даёт предлогам висеть в конце строки"],
      ["CTA verb first", "кнопка начинается с глагола"],
    ],
  },
  {
    name: "SEO",
    color: "#a3e635",
    kinds: ["heading", "link", "section", "img"],
    tags: ["og:title", "h1→h2", "canonical", "alt"],
    logs: [
      ["og:title 58 chars", "заголовок для превью в соцсетях"],
      ["canonical /en", "одна каноническая ссылка на язык"],
      ["hreflang ru en ky", "поисковик знает все три языка"],
      ["jsonld Organization", "структурированные данные о компании"],
    ],
  },
  {
    name: "A11y",
    color: "#34d399",
    kinds: ["button", "link", "form", "icon"],
    tags: ["aria", "focus-ring", "contrast", "44px"],
    logs: [
      ["aria-label «Поиск»", "поле поиска озвучивается скринридером"],
      ["contrast 7.2:1 ✓", "контраст текста выше нормы AAA"],
      ["focus-visible ring", "видимая рамка при навигации с клавиатуры"],
      ["tabindex order", "порядок Tab совпадает с визуальным"],
    ],
  },
  {
    name: "Map",
    color: "#38bdf8",
    kinds: ["card", "img", "section"],
    tags: ["pins", "geo", "tiles", "bbox"],
    logs: [
      ["pin 42.87, 74.59", "ставит метку Бишкека"],
      ["Иссык-Куль bbox", "границы региона для карты туров"],
      ["tiles z=8", "подгружает тайлы нужного масштаба"],
      ["cluster 12", "объединяет близкие метки в кластер"],
    ],
  },
  {
    name: "Booking",
    color: "#fb7185",
    kinds: ["button", "form", "card"],
    tags: ["checkout", "date", "CTA", "guests"],
    logs: [
      ["CTA hover state", "кнопка бронирования реагирует на наведение"],
      ["date-picker ru", "календарь на русском, неделя с понедельника"],
      ["guests 2 → 4", "проверяет расчёт на четырёх гостей"],
      ["deposit 20%", "считает предоплату по туру"],
    ],
  },
  {
    name: "Pricing",
    color: "#fbbf24",
    kinds: ["card", "text", "button"],
    tags: ["currency", "round", "discount", "badge"],
    logs: [
      ["от 4 500 сом", "цена с неразрывным пробелом"],
      ["USD → KGS 89.4", "пересчёт по сегодняшнему курсу"],
      ["round to 100", "округляет до сотен сомов"],
      ["badge −15%", "бейдж скидки на карточке"],
    ],
  },
  {
    name: "Auth",
    color: "#818cf8",
    kinds: ["button", "link", "form"],
    tags: ["oauth", "session", "token", "redirect"],
    logs: [
      ["oauth google ✓", "вход через Google работает"],
      ["session refresh 1h", "сессия обновляется без повторного входа"],
      ["magic link", "вход по ссылке из письма"],
      ["redirect /account", "после входа ведёт в кабинет"],
    ],
  },
  {
    name: "Images",
    color: "#fb923c",
    kinds: ["img", "card", "hero"],
    tags: ["grading", "srcset", "webp", "blur-up"],
    logs: [
      ["srcset 960w 1920w", "телефон получает фото поменьше"],
      ["webp q82", "сжимает без видимой потери качества"],
      ["lcp preload", "главное фото грузится первым"],
      ["blur-up 12px", "размытая заглушка до загрузки фото"],
    ],
  },
  {
    name: "Icons",
    color: "#2dd4bf",
    kinds: ["icon", "button", "link"],
    tags: ["stroke 1.5", "20px", "lucide", "optical"],
    logs: [
      ["stroke 1.5px", "одинаковая толщина линий у всех иконок"],
      ["lucide dynamic", "иконки категорий грузятся по требованию"],
      ["size 20 → 18", "иконка не крупнее текста рядом"],
      ["align baseline", "иконка сидит на базовой линии текста"],
    ],
  },
  {
    name: "Footer",
    color: "#e879f9",
    kinds: ["footer", "link", "section"],
    tags: ["columns", "legal", "links", "liquid glass"],
    logs: [
      ["links 4 cols", "ссылки футера в четыре колонки"],
      ["© 2026", "обновляет год в копирайте"],
      ["legal/privacy", "ссылки на оферту и политику"],
      ["lang switch ru en ky", "переключатель языков в футере"],
    ],
  },
  {
    name: "QA",
    color: "#86efac",
    kinds: ["button", "card", "form", "link", "heading"],
    tags: ["check", "assert", "e2e", "a11y"],
    logs: [
      ["e2e home ✓", "сквозной тест главной прошёл"],
      ["no overflow-x ✓", "нет горизонтальной прокрутки"],
      ["tap target 44px ✓", "кнопки удобно нажимать пальцем"],
      ["cls 0.00 ✓", "страница не прыгает при загрузке"],
    ],
  },
  {
    name: "Perf",
    color: "#67e8f9",
    kinds: ["img", "section", "grid", "card"],
    tags: ["lcp", "lazy", "cache", "preload"],
    logs: [
      ["lcp 1.2s", "главное фото показано за 1,2 с"],
      ["lazy below fold", "фото ниже экрана грузятся позже"],
      ["preconnect supabase", "соединение с базой открыто заранее"],
      ["bundle −18kb", "выбрасывает неиспользуемый код"],
    ],
  },
  {
    name: "Deploy",
    color: ACCENT,
    kinds: ["section", "hero", "footer", "card"],
    tags: ["edge", "build", "cache", "sw.js"],
    logs: [
      ["build 14s", "сборка проекта заняла 14 секунд"],
      ["edge cache warm", "страницы разложены по CDN"],
      ["sw.js v42", "обновляет service worker"],
      ["dns ok", "домен отвечает со всех регионов"],
    ],
  },
];

/* ------------------------------------------------------------------ */
/* timeline (seconds)                                                  */
/* ------------------------------------------------------------------ */

const T_BUILD = 3; // agents are in, the chaotic work starts
const T_POLISH = 20; // everyone back to the hero
const T_SHIP = 27; // «shipped ✓», cursors fly out
const T_FADE = 28.6; // the overlay fades
const T_END = 30;
const HOLD = 2.6; // build: seconds at the bottom of the page (the credit) before the polish
const LOG_LINES = 7; // the terminal keeps this many entries (4 on phones)
const NARROW = 640; // phones: the terminal spans the width under the site header

type Phase = "enter" | "build" | "polish" | "ship" | "done";

/* ------------------------------------------------------------------ */
/* helpers                                                             */
/* ------------------------------------------------------------------ */

const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const rnd = (a: number, b: number) => a + Math.random() * (b - a);
const pick = <T>(arr: readonly T[]): T => arr[Math.floor(Math.random() * arr.length)] as T;
const smooth = (t: number) => {
  const x = clamp(t, 0, 1);
  return x * x * (3 - 2 * x);
};
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeIn = (t: number) => t * t * t;
const bez = (p0: number, p1: number, p2: number, p3: number, t: number) => {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
};

function h(tag: string, cls?: string, parent?: Element): HTMLElement {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (parent) parent.appendChild(el);
  return el;
}

/* ------------------------------------------------------------------ */
/* page scan                                                           */
/* ------------------------------------------------------------------ */

type Target = {
  el: Element;
  kind: Kind;
  label: string;
  docX: number;
  docY: number;
  w: number;
  h: number;
  sizeText: string;
};

const KIND_LIMITS: Partial<Record<Kind, number>> = {
  icon: 40,
  text: 40,
  link: 60,
  button: 60,
  card: 60,
  img: 60,
  grid: 24,
};

/** The page's elements between minDocY and maxDocY (document coordinates). */
function scanPage(vw: number, minDocY: number, maxDocY: number): Target[] {
  const main = document.querySelector("main") ?? document.body;
  const footer = document.querySelector("footer");
  const out: Target[] = [];
  const seen = new Set<Element>();
  const counts: Partial<Record<Kind, number>> = {};
  const sx = window.scrollX;
  const sy = window.scrollY;

  // Carousels and the like clip their children (overflow): what lies outside
  // the clip is not on screen, though its box may be.
  const clips = new Map<Element, { x: boolean; y: boolean; r: DOMRect } | null>();
  const clipOf = (el: Element) => {
    let c = clips.get(el);
    if (c === undefined) {
      const cs = getComputedStyle(el);
      const x = cs.overflowX !== "visible";
      const y = cs.overflowY !== "visible";
      c = x || y ? { x, y, r: el.getBoundingClientRect() } : null;
      clips.set(el, c);
    }
    return c;
  };
  const clipped = (el: Element, cx: number, cy: number) => {
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const c = clipOf(p);
      if (!c) continue;
      if (c.x && (cx < c.r.left || cx > c.r.right)) return true;
      if (c.y && (cy < c.r.top || cy > c.r.bottom)) return true;
    }
    return false;
  };

  const add = (el: Element, kind: Kind, label: string, minW: number, minH: number) => {
    if (seen.has(el)) return;
    const limit = KIND_LIMITS[kind];
    if (limit !== undefined && (counts[kind] ?? 0) >= limit) return;
    if (el.closest("[inert], [aria-hidden='true'], .ad-root, [class*='marquee']")) return;
    const r = el.getBoundingClientRect();
    if (r.width < minW || r.height < minH) return;
    const cx = r.left + r.width / 2;
    if (cx < 0 || cx > vw) return; // off to the side
    if (clipped(el, cx, r.top + r.height / 2)) return;
    const docY = r.top + sy;
    if (docY > maxDocY || docY + r.height < minDocY) return;
    if (
      typeof el.checkVisibility === "function" &&
      !el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
    )
      return;
    seen.add(el);
    counts[kind] = (counts[kind] ?? 0) + 1;
    let sizeText = `${label} · ${Math.round(r.width)}×${Math.round(r.height)}`;
    if (el instanceof HTMLImageElement && el.naturalWidth > 0)
      sizeText = `${label} · ${el.naturalWidth}×${el.naturalHeight}`;
    out.push({ el, kind, label, docX: r.left + sx, docY, w: r.width, h: r.height, sizeText });
  };

  main.querySelectorAll("section").forEach((s, i) => {
    add(s, i === 0 ? "hero" : "section", i === 0 ? "HERO" : "SECTION", 200, 80);
  });
  main.querySelectorAll("h1, h2, h3").forEach((el) => add(el, "heading", el.tagName, 40, 14));
  main.querySelectorAll("img, video, picture").forEach((el) => {
    add(el, "img", el.tagName === "VIDEO" ? "VIDEO" : "IMG", 48, 36);
  });
  main.querySelectorAll("ul, ol").forEach((el) => {
    if (el.children.length >= 3) add(el, "grid", "GRID", 240, 100);
  });
  main.querySelectorAll("article, li > a, [class*='card']").forEach((el) => {
    add(el, "card", "CARD", 120, 110);
  });
  main.querySelectorAll("form, input, textarea, select").forEach((el) => {
    add(el, "form", el.tagName === "FORM" ? "FORM" : "INPUT", 80, 28);
  });
  main
    .querySelectorAll("button, [role='button']")
    .forEach((el) => add(el, "button", "BTN", 36, 24));
  main.querySelectorAll("a[href]").forEach((el) => add(el, "link", "LINK", 48, 20));
  main.querySelectorAll("svg").forEach((el) => add(el, "icon", "ICON", 16, 16));
  main.querySelectorAll("p").forEach((el) => add(el, "text", "TEXT", 160, 16));
  // «Дирижёр Zhantai Dan и оркестр AI-Agents» (SiteFooter): the Copy agent types it
  const credit = document.querySelector("[data-agents-credit]");
  if (credit) add(credit, "footer", "CREDIT", 40, 10);
  if (footer) {
    add(footer, "footer", "FOOTER", 200, 60);
    let n = 0;
    footer.querySelectorAll("a[href]").forEach((el) => {
      if (n++ < 20 && !el.closest("[data-agents-credit]")) add(el, "footer", "LINK", 40, 16);
    });
  }
  out.sort((a, b) => a.docY - b.docY);
  return out;
}

/* ------------------------------------------------------------------ */
/* the demo                                                            */
/* ------------------------------------------------------------------ */

type State = "hidden" | "fly" | "work" | "pause" | "exit" | "gone";

type Agent = {
  i: number;
  spec: AgentSpec;
  col: number; // preferred third of the screen
  speed: number;
  state: State;
  t0: number; // state start
  dur: number; // state length
  x: number; // rendered viewport position
  y: number;
  jx: number; // repulsion offset
  jy: number;
  target: Target | null;
  ax: number; // anchor inside the target's rect (fractions)
  ay: number;
  axT: number;
  ayT: number;
  // flight, relative to the anchor: from → ctrl1 → ctrl2 → 0
  fx: number;
  fy: number;
  c1x: number;
  c1y: number;
  c2x: number;
  c2y: number;
  // exit flight in viewport coordinates
  ex: number;
  ey: number;
  sx: number;
  sy: number;
  enterAt: number;
  clickAt: number;
  moved: boolean;
  tag: string;
  logIdx: number;
  workStart: number;
  // DOM
  cur: HTMLElement;
  frame: HTMLElement;
  frameSize: HTMLElement;
  frameTag: HTMLElement;
  frameOn: boolean;
  frameRect: { l: number; t: number; w: number; h: number };
};

type Placeholder = {
  el: Element;
  node: HTMLElement;
  docY: number;
  h: number;
  revealAt: number;
  done: boolean;
};

type TypeFx = {
  el: HTMLElement;
  agent: Agent;
  nodes: Text[];
  originals: string[];
  total: number;
  shown: number;
  t0: number;
  cps: number;
  /** The block that keeps its height while the text is gone, and its own min-height. */
  box: HTMLElement;
  minHeight: string;
};

class Demo {
  private root: HTMLElement;
  private style: HTMLStyleElement;
  private doc: HTMLElement;
  private guides: HTMLElement[] = [];
  private rings: HTMLElement[] = [];
  private ringIdx = 0;
  private caret: HTMLElement;
  private logBox: HTMLElement;
  private logBody: HTMLElement;
  private layersEl: HTMLElement;
  private layersTotalEl: HTMLElement;
  private barEl: HTMLElement;
  private statusEl: HTMLElement;
  private stampEl: HTMLElement;
  private hudEl: HTMLElement;

  private agents: Agent[] = [];
  private targets: Target[] = [];
  private claimed = new Set<Element>();
  private placeholders = new Map<Element, Placeholder>();
  private typeFx: TypeFx | null = null;
  private rectCache = new Map<Element, DOMRect>();

  private vw = 1;
  private vh = 1;
  private scrollMax = 0; // eased towards scrollMaxTarget: lazy sections change the page
  private scrollMaxTarget = 0;
  private scrollBack = 1.4; // polish: seconds to scroll back to the top
  private heroBottom = 0;
  private topSafe = 64; // cursors stay below this (phones: below the terminal)
  private bottomSafe = 1012; // …and above this: the HUD's top
  private rescanAt = -1; // when the area around the screen is due a scan (after the page jumped)
  private logLines = LOG_LINES;
  private seenEls = new Set<Element>(); // every element scanned this run: the layer count
  private creditText = "";
  private creditHref = "";
  private creditTyped = false;
  private creditLogs = 0;
  private reduced = false;

  private raf = 0;
  private lastTs = 0;
  private now = 0;
  private paused = false;
  private phase: Phase = "enter";
  private lastScan = -10;
  private running = false;
  private mounted = false;
  private layersTotal = 255;
  private layersShown = 0;
  private statusText = "";
  private logQueue: { agent: Agent | null; text: string; why?: string }[] = [];
  private lastLog = -10;
  private cursorHidden = false;

  constructor() {
    this.style = document.createElement("style");
    this.style.textContent = css;
    this.root = h("div", "ad-root");
    this.root.setAttribute("aria-hidden", "true");
    h("div", "ad-vignette", this.root);
    this.doc = h("div", "ad-doc", this.root);
    for (let i = 0; i < 4; i++) {
      this.guides.push(h("div", "ad-guide h", this.root), h("div", "ad-guide h", this.root));
      this.guides.push(h("div", "ad-guide v", this.root), h("div", "ad-guide v", this.root));
    }
    for (let i = 0; i < 10; i++) this.rings.push(h("div", "ad-ring", this.root));
    this.caret = h("div", "ad-caret", this.root);

    AGENT_SPECS.forEach((spec, i) => this.agents.push(this.makeAgent(spec, i)));

    // HUD
    this.logBox = h("div", "ad-log ad-glass", this.root);
    const head = h("div", "ad-log-head", this.logBox);
    h("i", undefined, head);
    h("i", undefined, head);
    h("i", undefined, head);
    h("span", undefined, head).textContent = "agents.log — что делают агенты";
    this.logBody = h("div", "ad-log-body", this.logBox);
    const live = h("div", "ad-live ad-glass", this.root);
    h("i", undefined, live);
    live.appendChild(document.createTextNode(`${AGENT_SPECS.length} agents live`));

    const hud = h("div", "ad-hud ad-glass", this.root);
    this.hudEl = hud;
    const avs = h("div", "ad-avs", hud);
    AGENT_SPECS.slice(0, 6).forEach((s) => {
      const a = h("i", undefined, avs);
      a.style.setProperty("--c", s.color);
      a.textContent = s.name.slice(0, 1);
    });
    h("i", "more", avs).textContent = `+${AGENT_SPECS.length - 6}`;
    h("span", "ad-k", hud).textContent = `${AGENT_SPECS.length} agents`;
    h("span", "ad-sep", hud);
    const layers = h("span", "ad-layers", hud);
    this.layersEl = h("b", undefined, layers);
    layers.appendChild(document.createTextNode(" / "));
    this.layersTotalEl = h("span", undefined, layers);
    h("span", "ad-lw", layers).textContent = " layers";
    const bar = h("span", "ad-bar", hud);
    this.barEl = h("i", undefined, bar);
    this.statusEl = h("span", "ad-status", hud);
    h("span", "ad-paused", hud).textContent = "⏸ paused";
    this.stampEl = h("div", "ad-stamp ad-glass", this.root);
    this.stampEl.textContent = "shipped ✓";

    this.onResize();
  }

  private makeAgent(spec: AgentSpec, i: number): Agent {
    const cur = h("div", "ad-cur", this.root);
    cur.style.setProperty("--c", spec.color);
    cur.innerHTML =
      `<svg viewBox="0 0 18 22" aria-hidden="true"><path d="M2 2 L2 17.5 L6.3 13.4 L9.4 20.4 L12.6 19 L9.6 12.2 L15.2 12.2 Z" fill="${spec.color}" stroke="#0b0d10" stroke-width="1.3" stroke-linejoin="round"/></svg>` +
      `<b>${spec.name}</b>`;
    const frame = h("div", "ad-frame", this.root);
    frame.style.setProperty("--c", spec.color);
    for (let k = 0; k < 4; k++) h("i", undefined, frame);
    const frameSize = h("span", "ad-size", frame);
    const frameTag = h("span", "ad-tag", frame);
    return {
      i,
      spec,
      col: i % 3,
      speed: rnd(520, 1100),
      state: "hidden",
      t0: 0,
      dur: 0,
      x: -100,
      y: -100,
      jx: 0,
      jy: 0,
      target: null,
      ax: 0.5,
      ay: 0.5,
      axT: 0.5,
      ayT: 0.5,
      fx: 0,
      fy: 0,
      c1x: 0,
      c1y: 0,
      c2x: 0,
      c2y: 0,
      ex: 0,
      ey: 0,
      sx: 0,
      sy: 0,
      enterAt: 0,
      clickAt: -1,
      moved: false,
      tag: "",
      logIdx: Math.floor(Math.random() * spec.logs.length),
      workStart: 0,
      cur,
      frame,
      frameSize,
      frameTag,
      frameOn: false,
      frameRect: { l: 0, t: 0, w: 0, h: 0 },
    };
  }

  /* ---------------- lifecycle ---------------- */

  get isRunning() {
    return this.mounted;
  }

  start(): void {
    if (this.mounted) return this.restart();
    this.mounted = true;
    this.running = true;
    this.reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    document.head.appendChild(this.style);
    document.body.appendChild(this.root);
    window.addEventListener("resize", this.onResize);
    window.addEventListener("keydown", this.onKey);
    this.reset();
    this.lastTs = 0;
    this.raf = requestAnimationFrame(this.tick);
    requestAnimationFrame(() => this.root.classList.add("is-on"));
  }

  stop(): void {
    if (!this.mounted) return;
    this.mounted = false;
    this.running = false;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("keydown", this.onKey);
    this.endTyping();
    this.root.remove();
    this.style.remove();
    this.root.classList.remove("is-on", "is-paused");
    if (this.cursorHidden) this.hideCursor(false);
  }

  restart(): void {
    if (!this.mounted) return this.start();
    this.endTyping();
    this.reset();
    this.root.classList.add("is-on");
    if (!this.running) {
      this.running = true;
      this.lastTs = 0;
      this.raf = requestAnimationFrame(this.tick);
    }
  }

  togglePause() {
    if (!this.running) return;
    this.paused = !this.paused;
    this.root.classList.toggle("is-paused", this.paused);
  }

  destroy() {
    this.stop();
  }

  private reset() {
    this.now = 0;
    this.paused = false;
    this.phase = "enter";
    this.lastScan = -10;
    this.lastLog = -10;
    this.logQueue = [];
    this.layersShown = 0;
    this.statusText = "";
    this.claimed.clear();
    this.rectCache.clear();
    this.root.classList.remove("is-paused");
    this.root.dataset["phase"] = "enter";
    this.stampEl.classList.remove("is-on");
    this.logBody.replaceChildren();
    for (const g of this.guides) g.classList.remove("is-on");
    for (const p of this.placeholders.values()) p.node.remove();
    this.placeholders.clear();
    this.seenEls.clear();
    this.creditTyped = false;
    this.creditLogs = 0;
    if (!this.reduced) window.scrollTo({ top: 0, behavior: "instant" });
    this.onResize();
    const credit = document.querySelector("[data-agents-credit]");
    this.creditText = credit?.textContent?.replace(/\s+/g, " ").trim() ?? "";
    const own = credit?.querySelector<HTMLAnchorElement>("a[href^='http']");
    this.creditHref = own ? own.href.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "") : "";
    const hero = document.querySelector("main section");
    this.heroBottom = hero ? hero.getBoundingClientRect().bottom + window.scrollY : this.vh;
    const y = window.scrollY;
    this.scan(y - this.vh * 0.5, y + this.vh * 3.5);
    // scroll-driven effects (the hero's exit fade) catch up with the jump a frame later
    this.rescanAt = 0.15;
    this.agents.forEach((a, i) => {
      a.state = "hidden";
      a.target = null;
      a.jx = a.jy = 0;
      a.enterAt = 0.15 + i * 0.09 + Math.random() * 0.5;
      a.cur.classList.remove("is-on", "is-down");
      this.hideFrame(a);
      // start off-screen, somewhere around the edge
      const side = Math.floor(Math.random() * 4);
      a.x = side === 0 ? -60 : side === 1 ? this.vw + 60 : rnd(0, this.vw);
      a.y = side === 2 ? -60 : side === 3 ? this.vh + 60 : rnd(0, this.vh);
      this.placeCursor(a);
    });
    this.setStatus("building…");
    this.barEl.style.transform = "scaleX(0)";
  }

  private onResize = () => {
    this.vw = window.innerWidth;
    this.vh = window.innerHeight;
    const narrow = this.vw <= NARROW;
    this.logLines = narrow ? 4 : LOG_LINES;
    // phones: the terminal spans the width, the cursors work below it
    this.topSafe = narrow ? Math.round(this.logBox.getBoundingClientRect().bottom) + 6 : 64;
    // the HUD rises above the site's tab bar when there is one (--tabbar-offset)
    const hud = this.hudEl.getBoundingClientRect();
    this.bottomSafe = hud.height > 0 ? Math.round(hud.top) - 10 : this.vh - 68;
    this.measure(true);
  };

  /** The whole page is the build's scroll range; jump: at once (start, resize), else eased. */
  private measure(jump = false) {
    this.scrollMaxTarget = Math.max(0, document.documentElement.scrollHeight - this.vh);
    if (jump) this.scrollMax = this.scrollMaxTarget;
    this.scrollBack = clamp(this.scrollMaxTarget / 3000, 1.2, 2.2);
  }

  private onKey = (e: KeyboardEvent) => {
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.code === "Space") {
      e.preventDefault();
      this.togglePause();
    } else if (e.code === "KeyR" && !e.shiftKey) {
      e.preventDefault();
      this.restart();
    } else if (e.code === "KeyH" && !e.shiftKey) {
      e.preventDefault();
      this.hideCursor(!this.cursorHidden);
    }
  };

  private hideCursor(on: boolean) {
    this.cursorHidden = on;
    document.documentElement.style.cursor = on ? "none" : "";
  }

  /* ---------------- scanning ---------------- */

  private scan(minDocY: number, maxDocY: number) {
    this.lastScan = this.now;
    this.targets = scanPage(this.vw, minDocY, maxDocY);
    for (const t of this.targets) this.seenEls.add(t.el);
    this.layersTotal = clamp(this.seenEls.size, 96, 255);
    this.layersTotalEl.textContent = String(this.layersTotal);
    if (this.now < 0.1)
      this.logQueue.push({
        agent: null,
        text: `▶ scan DOM: ${this.targets.length} элементов, 18 агентов на старте`,
        why: "каждый агент берёт элементы своей специальности и держит дистанцию",
      });
    // grey placeholders over the photos (document layer, scrolls with the page)
    for (const t of this.targets) {
      if (t.kind !== "img" || t.w < 96 || t.h < 64 || this.placeholders.has(t.el)) continue;
      if (this.phase === "polish" || this.phase === "ship") continue;
      const node = h("div", "ad-ph", this.doc);
      node.style.left = `${t.docX}px`;
      node.style.top = `${t.docY}px`;
      node.style.width = `${t.w}px`;
      node.style.height = `${t.h}px`;
      node.dataset["label"] = t.sizeText;
      let radius = getComputedStyle(t.el).borderRadius;
      if ((radius === "0px" || radius === "") && t.el.parentElement)
        radius = getComputedStyle(t.el.parentElement).borderRadius;
      if (radius && radius !== "0px") node.style.borderRadius = radius;
      this.placeholders.set(t.el, {
        el: t.el,
        node,
        docY: t.docY,
        h: t.h,
        revealAt: -1,
        done: false,
      });
    }
  }

  private rect(el: Element): DOMRect {
    let r = this.rectCache.get(el);
    if (!r) {
      r = el.getBoundingClientRect();
      this.rectCache.set(el, r);
    }
    return r;
  }

  /** How much of an element must stay in the working area (between the top band and the HUD). */
  private keep(h: number) {
    return Math.min(80, h * 0.6);
  }

  /** Mostly scrolled out of the working area: a thin strip left is not worth a cursor. */
  private offScreen(r: DOMRect) {
    const top = Math.max(r.top, this.topSafe);
    const bottom = Math.min(r.bottom, this.bottomSafe);
    return bottom - top < this.keep(r.height);
  }

  /** The point the agent hovers over: inside the element's visible part. */
  private anchor(a: Agent, r: DOMRect) {
    const x0 = Math.max(r.left, 12);
    const x1 = Math.min(r.right, this.vw - 12);
    const y0 = Math.max(r.top, this.topSafe);
    const y1 = Math.min(r.bottom, this.bottomSafe - 16);
    const x = x1 > x0 ? lerp(x0, x1, a.ax) : clamp(r.left + r.width / 2, 12, this.vw - 12);
    const y =
      y1 > y0
        ? lerp(y0, y1, a.ay)
        : clamp(r.top + r.height / 2, this.topSafe, this.bottomSafe - 16);
    return { x, y };
  }

  private pickTarget(a: Agent): Target | null {
    // Live boxes (cached for the frame), not the ones stored at the scan: the
    // page may have reflowed or a route change may hide it for a moment, and
    // the choice must agree with offScreen() or the agent would re-pick forever.
    const sy = window.scrollY;
    const lo = this.topSafe > 64 ? this.topSafe + 10 : 8;
    const hi = this.vh - 8;
    const polish = this.phase === "polish";
    let best: Target | null = null;
    let bestScore = -Infinity;
    for (const t of this.targets) {
      if (t === a.target || !t.el.isConnected) continue; // the same one, or another page now
      const r = this.rect(t.el);
      if (r.width === 0 || r.height === 0) continue; // hidden now
      const cy = r.top + Math.min(r.height, this.vh) / 2;
      if (cy < lo || cy > hi) continue;
      // well inside the working area, so offScreen() does not drop it at once
      const visTop = Math.max(r.top, this.topSafe);
      const visBottom = Math.min(r.bottom, this.bottomSafe);
      if (visBottom - visTop < Math.min(r.height, this.keep(r.height) + 20)) continue;
      if (polish && !this.reduced && cy + sy > Math.max(this.heroBottom, this.vh * 0.9)) continue;
      let s = Math.random() * 2.2;
      const ki = a.spec.kinds.indexOf(t.kind);
      s += ki >= 0 ? 3 - ki * 0.6 : -1.6;
      if (this.claimed.has(t.el)) s -= 6;
      const tx = r.left + r.width / 2;
      if (Math.floor((tx / this.vw) * 3) === a.col) s += 1.1;
      if (r.height > this.vh * 0.7) s -= 1.2; // whole sections are less fun than their parts
      // the credit is Copy's to type; the others come once it is there
      if (t.label === "CREDIT") {
        if (a.spec.name === "Copy") s += this.creditTyped ? -2 : 3;
        else s += this.creditTyped && !this.typeFx ? 1 : -5;
      }
      // the page goes up: what is lower stays longer (phones scroll a longer way, faster)
      if (this.phase === "build") s += (cy / this.vh) * (this.topSafe > 64 ? 5 : 2.4);
      for (const o of this.agents) {
        if (o === a || o.state === "hidden" || o.state === "gone") continue;
        const d = Math.hypot(o.x - tx, o.y - cy);
        if (d < 150) s -= (150 - d) / 55;
      }
      if (s > bestScore) {
        bestScore = s;
        best = t;
      }
    }
    // nothing usable around the screen (the page changed under the scan): look again soon
    if (!best && this.rescanAt < 0 && this.now - this.lastScan > 0.5) this.rescanAt = this.now;
    return best;
  }

  /* ---------------- states ---------------- */

  private startFly(a: Agent, t: Target) {
    if (a.target) this.claimed.delete(a.target.el);
    a.target = t;
    this.claimed.add(t.el);
    const big = t.h > this.vh * 0.7;
    a.ax = a.axT = rnd(0.2, 0.8);
    a.ay = a.ayT = big ? rnd(0.15, 0.5) : rnd(0.25, 0.8);
    const p = this.anchor(a, this.rect(t.el));
    a.fx = a.x + a.jx - p.x;
    a.fy = a.y + a.jy - p.y;
    const dist = Math.hypot(a.fx, a.fy);
    const nx = -a.fy / (dist || 1);
    const ny = a.fx / (dist || 1);
    const bend = dist * rnd(0.12, 0.42) * (Math.random() < 0.5 ? -1 : 1);
    a.c1x = a.fx * 0.66 + nx * bend;
    a.c1y = a.fy * 0.66 + ny * bend;
    a.c2x = a.fx * 0.25 + nx * bend * 0.45;
    a.c2y = a.fy * 0.25 + ny * bend * 0.45;
    a.state = "fly";
    a.t0 = this.now;
    a.dur = this.reduced ? 0.5 : clamp(dist / a.speed, 0.32, 1.7) + rnd(0, 0.15);
    a.jx = a.jy = 0;
    this.hideFrame(a);
  }

  private startWork(a: Agent) {
    const t = a.target;
    if (!t) return this.startPause(a, 0.2);
    a.state = "work";
    a.t0 = this.now;
    a.moved = false;
    a.workStart = this.now;
    const polish = this.phase === "polish";
    a.dur = polish ? rnd(0.5, 1.3) : rnd(0.9, 2.4);
    a.tag = polish
      ? pick(["polish", "final", "ship-check", a.spec.tags[0] ?? "polish"])
      : pick(a.spec.tags);
    a.clickAt = Math.random() < 0.45 && !this.reduced ? this.now + rnd(0.05, 0.3) : -1;
    a.frameTag.textContent = a.tag;
    a.frameSize.textContent = t.sizeText;
    a.frame.classList.add("is-on");
    a.frameOn = true;
    a.frameRect.w = -1; // force a write
    // the photo under the Images / Perf / Hero cursor shows up right away
    const ph = this.placeholders.get(t.el);
    if (ph && !ph.done) this.reveal(ph);
    // the Copy agent types a heading, or — once, during the build — the credit in the footer
    const typeable =
      t.kind === "heading" || (t.label === "CREDIT" && this.phase === "build" && !this.creditTyped);
    // during the build the page carries headings up: one high on screen would be gone mid-word
    const room =
      this.phase !== "build" ||
      t.label === "CREDIT" ||
      this.rect(t.el).top > this.topSafe + (this.bottomSafe - this.topSafe) * 0.3;
    if (a.spec.name === "Copy" && typeable && room && !this.typeFx && !this.reduced) {
      const n = this.beginTyping(a, t.el as HTMLElement);
      if (n > 0) a.dur = Math.max(1.3, n / 26 + 0.6);
      if (n > 0 && t.label === "CREDIT") this.creditTyped = true;
    }
    if (t.label === "CREDIT") {
      if (this.phase === "build" && this.creditLogs++ < 3) this.logQueue.push(this.creditLog(a));
    } else if (Math.random() < 0.8 || this.now < T_BUILD + 2) {
      const [cmd, why] = a.spec.logs[a.logIdx++ % a.spec.logs.length] ?? ["", ""];
      this.logQueue.push({ agent: a, text: `${t.label.toLowerCase()} · ${cmd}`, why });
    }
  }

  /** The terminal on the credit: «Дирижёр Zhantai Dan и оркестр AI-Agents». */
  private creditLog(a: Agent): { agent: Agent; text: string; why: string } {
    if (this.typeFx?.agent === a)
      return {
        agent: a,
        text: `credit · «${this.creditText}»`,
        why: "печатает подпись: кто дирижирует оркестром агентов",
      };
    return pick([
      {
        agent: a,
        text: `credit · ${this.creditHref || "author"}`,
        why: "имя дирижёра ведёт на его GitHub",
      },
      {
        agent: a,
        text: "credit · AI-Agents → видео",
        why: "по клику оркестр показывает ролик этой сборки",
      },
    ]);
  }

  /** The credit is on screen: the Copy agent drops what it does and comes to type it. */
  private callCopyToCredit() {
    const t = this.targets.find((x) => x.label === "CREDIT");
    if (!t) return;
    const r = this.rect(t.el);
    if (r.top < this.topSafe || r.bottom > this.bottomSafe) return;
    const copy = this.agents.find((a) => a.spec.name === "Copy");
    if (!copy || copy.target?.el === t.el) return;
    if (copy.state !== "fly" && copy.state !== "work" && copy.state !== "pause") return;
    // a heading can wait: the credit is on screen for a moment only
    if (this.typeFx) this.endTyping();
    this.startFly(copy, t);
    copy.dur = Math.min(copy.dur, 0.55); // it hurries: the hold at the bottom is short
  }

  private startPause(a: Agent, dur: number) {
    a.state = "pause";
    a.t0 = this.now;
    a.dur = dur;
    this.hideFrame(a);
    if (this.typeFx?.agent === a) this.endTyping();
  }

  private startExit(a: Agent, delay: number) {
    a.state = "exit";
    a.t0 = this.now + delay;
    a.dur = this.reduced ? 0.4 : rnd(0.7, 1.1);
    a.sx = a.x + a.jx;
    a.sy = a.y + a.jy;
    // the nearest edge, well past it
    const dl = a.sx;
    const dr = this.vw - a.sx;
    const dt = a.sy;
    const db = this.vh - a.sy;
    const m = Math.min(dl, dr, dt, db);
    a.ex = m === dl ? -80 : m === dr ? this.vw + 80 : a.sx + rnd(-120, 120);
    a.ey = m === dt ? -80 : m === db ? this.vh + 80 : a.sy + rnd(-120, 120);
    a.jx = a.jy = 0;
    this.hideFrame(a);
    if (a.target) this.claimed.delete(a.target.el);
    a.target = null;
  }

  private hideFrame(a: Agent) {
    if (!a.frameOn) return;
    a.frameOn = false;
    a.frame.classList.remove("is-on");
  }

  /* ---------------- effects ---------------- */

  private reveal(p: Placeholder) {
    p.done = true;
    p.node.classList.add("is-revealed");
  }

  private beginTyping(a: Agent, el: HTMLElement): number {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const nodes: Text[] = [];
    const originals: string[] = [];
    let total = 0;
    let n: Node | null;
    while ((n = walker.nextNode())) {
      const text = n as Text;
      nodes.push(text);
      originals.push(text.data);
      total += text.data.length;
    }
    if (total === 0 || total > 140) return 0;
    // an inline element (the credit) holds its paragraph's height instead
    const box = getComputedStyle(el).display === "inline" ? (el.parentElement ?? el) : el;
    const height = box.getBoundingClientRect().height;
    this.typeFx = {
      el,
      agent: a,
      nodes,
      originals,
      total,
      shown: 0,
      t0: this.now + 0.25,
      cps: el.hasAttribute("data-agents-credit") ? rnd(30, 34) : rnd(22, 30),
      box,
      minHeight: box.style.minHeight,
    };
    box.style.minHeight = `${height}px`;
    for (const t of nodes) t.data = "";
    this.caret.style.setProperty("--c", a.spec.color);
    return total;
  }

  private endTyping() {
    const fx = this.typeFx;
    if (!fx) return;
    fx.nodes.forEach((t, i) => {
      const o = fx.originals[i] ?? "";
      if (t.data !== o) t.data = o;
    });
    fx.box.style.minHeight = fx.minHeight;
    this.caret.classList.remove("is-on");
    this.typeFx = null;
  }

  private stepTyping() {
    const fx = this.typeFx;
    if (!fx) return;
    const want = clamp(
      Math.floor((this.now - fx.t0) * fx.cps + Math.sin(this.now * 23) * 0.8),
      0,
      fx.total,
    );
    if (want !== fx.shown) {
      fx.shown = want;
      let left = want;
      fx.nodes.forEach((t, i) => {
        const o = fx.originals[i] ?? "";
        const take = clamp(left, 0, o.length);
        left -= take;
        const s = o.slice(0, take);
        if (t.data !== s) t.data = s;
      });
    }
    if (fx.shown >= fx.total && this.now - fx.t0 > fx.total / fx.cps + 0.5) this.endTyping();
  }

  /** The caret's place: after the last typed character (a layout read). */
  private caretPos(): { x: number; y: number; h: number } | null {
    const fx = this.typeFx;
    if (!fx || this.now < fx.t0) return null;
    let last: Text | null = null;
    for (const t of fx.nodes) if (t.data.length > 0) last = t;
    const range = document.createRange();
    if (last) range.setStart(last, last.data.length);
    else range.setStart(fx.el, 0);
    range.collapse(true);
    const r = range.getBoundingClientRect();
    if (r.height === 0) {
      const er = this.rect(fx.el);
      return { x: er.left, y: er.top, h: Math.min(er.height, 48) };
    }
    return { x: r.left, y: r.top, h: r.height };
  }

  private click(a: Agent) {
    const ring = this.rings[this.ringIdx++ % this.rings.length];
    if (!ring) return;
    ring.style.setProperty("--c", a.spec.color);
    ring.classList.remove("is-on");
    ring.style.transform = `translate3d(${a.x + a.jx}px, ${a.y + a.jy}px, 0)`;
    void ring.offsetWidth; // restart the animation
    ring.classList.add("is-on");
    a.cur.classList.add("is-down");
    const cur = a.cur;
    setTimeout(() => cur.classList.remove("is-down"), 130);
  }

  private pushLog(agent: Agent | null, text: string, why?: string) {
    const line = h("div", "ad-log-line");
    h("em", undefined, line).textContent = `${this.now.toFixed(1).padStart(4)}s`;
    if (agent) {
      line.style.setProperty("--c", agent.spec.color);
      h("b", undefined, line).textContent = agent.spec.name;
      h("span", undefined, line).textContent = `→ ${text}`;
    } else {
      line.classList.add("sys");
      h("span", undefined, line).textContent = text;
    }
    if (why) h("i", undefined, line).textContent = why;
    this.logBody.appendChild(line);
    while (this.logBody.children.length > this.logLines) this.logBody.firstElementChild?.remove();
  }

  private setStatus(text: string) {
    if (this.statusText === text) return;
    this.statusText = text;
    this.statusEl.textContent = text;
  }

  /* ---------------- the frame ---------------- */

  private tick = () => {
    if (!this.running) return;
    // performance.now(), not the rAF timestamp: deterministic renders (virtual time) keep it right
    const ts = performance.now();
    const dt = this.lastTs ? Math.min(0.05, (ts - this.lastTs) / 1000) : 0;
    this.lastTs = ts;
    if (!this.paused) this.now += dt;
    this.rectCache.clear();

    /* ---- phase ---- */
    const prev = this.phase;
    this.phase =
      this.now < T_BUILD
        ? "enter"
        : this.now < T_POLISH
          ? "build"
          : this.now < T_SHIP
            ? "polish"
            : this.now < T_END
              ? "ship"
              : "done";
    if (this.phase !== prev) this.onPhase(prev);

    /* ---- the page's scroll: the overlay drives it (not with reduced motion) ---- */
    if (!this.reduced && !this.paused) {
      let want: number | null = null;
      if (this.phase === "build")
        want = this.scrollMax * smooth((this.now - T_BUILD) / (T_POLISH - HOLD - T_BUILD));
      else if (this.phase === "polish")
        want =
          this.scrollMax * (1 - easeInOut(clamp((this.now - T_POLISH) / this.scrollBack, 0, 1)));
      else if (this.phase === "enter") want = 0;
      if (want !== null && Math.abs(window.scrollY - want) > 0.5)
        window.scrollTo({ top: want, behavior: "instant" });
    }
    const scrollY = window.scrollY;

    // the build scans the part of the page around the screen as it goes down
    if (this.phase === "build" && this.now - this.lastScan > 2) {
      this.measure();
      this.scan(scrollY - this.vh * 0.5, scrollY + this.vh * 3.5);
    }
    if (this.rescanAt >= 0 && this.now >= this.rescanAt) {
      this.rescanAt = -1;
      this.scan(scrollY - this.vh * 0.5, scrollY + this.vh * 2);
    }
    this.scrollMax += (this.scrollMaxTarget - this.scrollMax) * Math.min(1, dt * 2);
    if (this.phase === "build" && !this.creditTyped && !this.reduced) this.callCopyToCredit();
    // where the Copy agent's typing is (a read, before the writes below)
    const caret = this.caretPos();

    /* ---- agents: logic (reads rects; the cache keeps one read per element) ---- */
    const dec = Math.pow(0.001, dt); // repulsion offsets decay
    for (const a of this.agents) {
      a.jx *= dec;
      a.jy *= dec;
      if (a.target && !a.target.el.isConnected) {
        // a client-side navigation took the page away: look again around the screen
        if (this.typeFx?.el === a.target.el) this.endTyping();
        this.claimed.delete(a.target.el);
        a.target = null;
        if (this.rescanAt < 0) this.rescanAt = this.now;
      }
      switch (a.state) {
        case "hidden":
          if (this.phase === "enter" || this.phase === "build" || this.phase === "polish") {
            if (this.now >= a.enterAt) {
              const t = this.pickTarget(a);
              if (t) {
                a.cur.classList.add("is-on");
                this.startFly(a, t);
              } else a.enterAt = this.now + 0.12;
            }
          }
          break;
        case "fly": {
          const t = a.target;
          if (!t) {
            this.startPause(a, 0.1);
            break;
          }
          const r = this.rect(t.el);
          const next = this.offScreen(r) ? this.pickTarget(a) : null;
          if (next) {
            this.startFly(a, next);
            break;
          }
          const p = this.anchor(a, r);
          const k = clamp((this.now - a.t0) / a.dur, 0, 1);
          if (this.reduced) {
            // a cross-fade instead of a flight
            a.cur.classList.toggle("is-on", k >= 0.5);
            a.x = p.x;
            a.y = p.y;
          } else {
            const e = easeInOut(k);
            a.x = p.x + bez(a.fx, a.c1x, a.c2x, 0, e);
            a.y = p.y + bez(a.fy, a.c1y, a.c2y, 0, e);
          }
          if (k >= 1) this.startWork(a);
          break;
        }
        case "work": {
          const t = a.target;
          if (!t) {
            this.startPause(a, 0.1);
            break;
          }
          const typing = this.typeFx?.agent === a;
          const typingCredit = typing && !!this.typeFx?.el.hasAttribute("data-agents-credit");
          if (this.offScreen(this.rect(t.el)) && !typingCredit) {
            if (typing) this.endTyping(); // the heading went under the terminal or off screen
            // straight on to the next one, not a wait at the edge of the screen
            const next = this.pickTarget(a);
            if (next) this.startFly(a, next);
            else this.startPause(a, rnd(0.05, 0.25));
            break;
          }
          const k = (this.now - a.t0) / a.dur;
          if (!a.moved && k > 0.45 && !this.reduced) {
            a.moved = true;
            a.axT = clamp(a.ax + rnd(-0.22, 0.22), 0.1, 0.9);
            a.ayT = clamp(a.ay + rnd(-0.18, 0.18), 0.1, 0.9);
          }
          const f = Math.min(1, dt * 7);
          a.ax += (a.axT - a.ax) * f;
          a.ay += (a.ayT - a.ay) * f;
          const p = this.anchor(a, this.rect(t.el));
          // Copy's cursor rides just after the letters it types
          if (typing && caret) {
            p.x = clamp(caret.x + 8, 12, this.vw - 12);
            p.y = clamp(caret.y + caret.h * 0.7, this.topSafe, this.bottomSafe - 16);
          }
          if (!this.reduced) {
            p.x += Math.sin(this.now * 2.1 + a.i) * 1.6;
            p.y += Math.cos(this.now * 1.7 + a.i * 2) * 1.6;
          }
          // eased: a wrapping line or a reflow must not throw the cursor across the screen
          const ease = this.reduced ? 1 : Math.min(1, dt * 14);
          a.x += (p.x - a.x) * ease;
          a.y += (p.y - a.y) * ease;
          if (a.clickAt >= 0 && this.now >= a.clickAt) {
            a.clickAt = -1;
            this.click(a);
          }
          if (k >= 1) this.startPause(a, rnd(0.15, 0.6));
          break;
        }
        case "pause":
          if (this.now - a.t0 >= a.dur) {
            const t = this.pickTarget(a);
            if (t) this.startFly(a, t);
            else a.t0 = this.now;
          }
          break;
        case "exit": {
          const k = clamp((this.now - a.t0) / a.dur, 0, 1);
          if (this.now >= a.t0) {
            const e = easeIn(k);
            a.x = lerp(a.sx, a.ex, e);
            a.y = lerp(a.sy, a.ey, e);
            if (this.reduced) a.cur.classList.toggle("is-on", k < 0.5);
            if (k >= 1) {
              a.state = "gone";
              a.cur.classList.remove("is-on");
            }
          }
          break;
        }
        case "gone":
          break;
      }
    }

    /* ---- keep a distance: a soft push between close cursors ---- */
    if (!this.reduced) {
      const live = this.agents.filter(
        (a) => a.state === "fly" || a.state === "work" || a.state === "pause",
      );
      for (let i = 0; i < live.length; i++) {
        const a = live[i]!;
        for (let j = i + 1; j < live.length; j++) {
          const b = live[j]!;
          const dx = b.x + b.jx - (a.x + a.jx);
          const dy = b.y + b.jy - (a.y + a.jy);
          const d = Math.hypot(dx, dy) || 0.01;
          if (d < 64) {
            const push = ((64 - d) / 64) * 140 * dt;
            const ux = dx / d;
            const uy = dy / d;
            a.jx -= ux * push;
            a.jy -= uy * push;
            b.jx += ux * push;
            b.jy += uy * push;
          }
        }
      }
    }

    /* ---- reads for the effects ---- */
    const workRects: { a: Agent; r: DOMRect }[] = [];
    for (const a of this.agents)
      if (a.state === "work" && a.target) workRects.push({ a, r: this.rect(a.target.el) });
    workRects.sort((p, q) => q.a.workStart - p.a.workStart);

    /* ---- writes ---- */
    this.doc.style.transform = `translate3d(0, ${-scrollY}px, 0)`;
    for (const a of this.agents) {
      if (a.state === "hidden" || a.state === "gone") continue;
      this.placeCursor(a);
    }
    for (const { a, r } of workRects) {
      const l = Math.round(r.left);
      const t = Math.round(r.top);
      const w = Math.round(r.width);
      const hh = Math.round(r.height);
      const fr = a.frameRect;
      if (fr.l !== l || fr.t !== t || fr.w !== w || fr.h !== hh) {
        fr.l = l;
        fr.t = t;
        fr.w = w;
        fr.h = hh;
        a.frame.style.transform = `translate3d(${l}px, ${t}px, 0)`;
        a.frame.style.width = `${w}px`;
        a.frame.style.height = `${hh}px`;
        a.frame.classList.toggle("flip", t < 40);
      }
    }
    // Figma-like guides for the four most recent pieces of work
    for (let i = 0; i < 4; i++) {
      const w = workRects[i];
      const g = this.guides.slice(i * 4, i * 4 + 4);
      if (!w) {
        for (const el of g) el.classList.remove("is-on");
        continue;
      }
      const [top, bottom, left, right] = g;
      if (!top || !bottom || !left || !right) continue;
      const c = w.a.spec.color;
      for (const el of g) {
        el.style.setProperty("--g", c);
        el.classList.add("is-on");
      }
      top.style.transform = `translate3d(0, ${Math.round(w.r.top)}px, 0)`;
      bottom.style.transform = `translate3d(0, ${Math.round(w.r.bottom)}px, 0)`;
      left.style.transform = `translate3d(${Math.round(w.r.left)}px, 0, 0)`;
      right.style.transform = `translate3d(${Math.round(w.r.right)}px, 0, 0)`;
    }
    // typing (a page write) and its caret
    this.stepTyping();
    if (caret && this.typeFx) {
      this.caret.classList.add("is-on");
      this.caret.style.transform = `translate3d(${caret.x}px, ${caret.y}px, 0)`;
      this.caret.style.height = `${caret.h}px`;
    } else this.caret.classList.remove("is-on");
    // photos: the placeholders fade once their part of the page has been on screen a while
    const allReveal = this.phase === "polish" || this.phase === "ship" || this.phase === "done";
    for (const p of this.placeholders.values()) {
      if (!p.el.isConnected) {
        p.node.remove();
        this.placeholders.delete(p.el);
        continue;
      }
      if (p.done) continue;
      if (allReveal) {
        this.reveal(p);
        continue;
      }
      const visible = p.docY + p.h > scrollY && p.docY < scrollY + this.vh;
      if (visible && p.revealAt < 0) p.revealAt = this.now + rnd(0.9, 2.6);
      if (p.revealAt >= 0 && this.now >= p.revealAt) this.reveal(p);
    }
    // the log, one line at a time
    if (this.logQueue.length && this.now - this.lastLog > 0.3) {
      const e = this.logQueue.shift()!;
      this.lastLog = this.now;
      this.pushLog(e.agent, e.text, e.why);
      if (this.logQueue.length > 4) this.logQueue.length = 4;
    }
    this.stepHud();

    if (this.phase === "done") {
      this.running = false;
      this.endTyping();
      return;
    }
    this.raf = requestAnimationFrame(this.tick);
  };

  private placeCursor(a: Agent) {
    a.cur.style.transform = `translate3d(${(a.x + a.jx).toFixed(1)}px, ${(a.y + a.jy).toFixed(1)}px, 0)`;
  }

  private onPhase(prev: Phase) {
    this.root.dataset["phase"] = this.phase;
    if (this.phase === "polish") {
      this.setStatus("polishing…");
      this.logQueue = [
        {
          agent: null,
          text: "↑ polishing: все агенты → hero",
          why: "страница собрана, финальная проверка первого экрана",
        },
        { agent: this.agents[1]!, text: "hero · final pass", why: "контраст, заголовок, кнопка" },
      ];
      // everyone gets a fresh task at the top
      for (const a of this.agents)
        if (a.state === "work" && this.typeFx?.agent !== a)
          a.dur = Math.min(a.dur, this.now - a.t0 + 0.3);
      // the top of the page, where the scroll goes back; again once it has landed, when the
      // hero's exit fade (a scroll-driven animation) has let its title and search show
      if (this.reduced) this.scan(window.scrollY - this.vh * 0.5, window.scrollY + this.vh * 2);
      else {
        this.scan(0, this.vh * 1.6);
        this.rescanAt = T_POLISH + this.scrollBack + 0.15;
      }
    } else if (this.phase === "ship") {
      this.setStatus("shipped ✓");
      this.logQueue = [
        {
          agent: this.agents[17]!,
          text: "shipped ✓  edge cache warm",
          why: `${this.layersTotal} слоёв на проде, агенты уходят`,
        },
      ];
      this.lastLog = -10;
      this.stampEl.classList.add("is-on");
      this.endTyping();
      this.agents.forEach((a, i) => {
        if (a.state !== "gone") this.startExit(a, 0.25 + (i % 6) * 0.08 + Math.random() * 0.3);
      });
    } else if (this.phase === "done") {
      this.setStatus("shipped ✓");
    } else if (this.phase === "build" && prev === "enter") {
      this.scan(window.scrollY - this.vh * 0.5, window.scrollY + this.vh * 3.5);
      this.logQueue.push({
        agent: null,
        text: "↓ building: секции сверху вниз",
        why: "страница скроллится сама, агенты разбирают её по зонам",
      });
    }
  }

  private stepHud() {
    // progress along the timeline, shown as the layer counter
    const t = this.now;
    let p: number;
    if (t < T_BUILD) p = 0.06 * (t / T_BUILD);
    else if (t < T_POLISH) p = lerp(0.06, 0.8, smooth((t - T_BUILD) / (T_POLISH - T_BUILD)));
    else if (t < T_SHIP) p = lerp(0.8, 0.97, (t - T_POLISH) / (T_SHIP - T_POLISH));
    else p = 1;
    const want = Math.round(p * this.layersTotal);
    if (this.layersShown < want && !this.paused) {
      // bursts, so the counter looks like real work landing
      if (this.phase === "ship" || Math.random() < 0.3)
        this.layersShown = Math.min(want, this.layersShown + 1 + Math.floor(Math.random() * 3));
      this.layersEl.textContent = String(this.layersShown);
      this.barEl.style.transform = `scaleX(${(this.layersShown / this.layersTotal).toFixed(3)})`;
    }
    if (this.phase === "ship" && t >= T_FADE) this.root.classList.remove("is-on");
  }
}

/** Mounts nothing yet; the handle starts and stops the show. One per page. */
export function mountAgentsDemo(): DemoHandle {
  const demo = new Demo();
  return {
    start: () => demo.start(),
    stop: () => demo.stop(),
    toggle: () => (demo.isRunning ? demo.stop() : demo.start()),
    restart: () => demo.restart(),
    togglePause: () => demo.togglePause(),
    destroy: () => demo.destroy(),
    get running() {
      return demo.isRunning;
    },
  };
}
