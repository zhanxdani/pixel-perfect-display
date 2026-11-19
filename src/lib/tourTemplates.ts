import type { SiteLang } from "@/i18n";
import type { TourDraft } from "@/lib/tours";

/**
 * «Из шаблона» (docs/tour-wizard.md): the start of the tour wizard fills what
 * every tour of a kind repeats — what is included, what to bring, the
 * difficulty, the length and the frame of the program. The organizer edits
 * it to their own; nothing here is sent anywhere until they save.
 * In the editor's language (src/i18n/cabinet.ts): the texts go into the tour,
 * so an English tour gets English lists. TOUR_TEMPLATES is Russian,
 * TEMPLATE_TEXTS has English and Kyrgyz.
 */
export type TourTemplateId = "horse" | "trek" | "jeep" | "city" | "ethno" | "winter";

export type TourTemplate = {
  id: TourTemplateId;
  emoji: string;
  title: string;
  /** Under the title on the start screen: what it fills. */
  hint: string;
  /** The tour type it picks, the first of these the site has. */
  categorySlugs: readonly string[];
  draft: Pick<
    TourDraft,
    "difficulty" | "duration_hours" | "format" | "included" | "not_included" | "what_to_bring"
  > & { days?: TourDraft["days"] };
};

const lines = (...items: string[]) => items.join("\n");

const TOUR_TEMPLATES: readonly TourTemplate[] = [
  {
    id: "horse",
    emoji: "🐎",
    title: "Конный тур",
    hint: "Что взять, программа по дням",
    categorySlugs: ["horse-tours", "horse", "horseback"],
    draft: {
      difficulty: "medium",
      duration_hours: "72",
      format: "group",
      included: lines(
        "Лошадь и снаряжение",
        "Гид-проводник",
        "Ночёвки в юрте",
        "Питание по программе",
        "Трансфер из Бишкека и обратно",
      ),
      not_included: lines("Личные расходы", "Алкоголь"),
      what_to_bring: lines(
        "Удобные штаны для верховой езды",
        "Тёплая куртка и шапка",
        "Дождевик",
        "Солнцезащитный крем и очки",
        "Головной убор",
        "Налобный фонарик",
        "Личная аптечка",
        "Наличные",
      ),
      days: [
        { title: "Дорога и знакомство с лошадьми", description: "" },
        { title: "Переход через перевал", description: "" },
        { title: "Возвращение", description: "" },
      ],
    },
  },
  {
    id: "trek",
    emoji: "🥾",
    title: "Треккинг",
    hint: "Снаряжение, сложность",
    categorySlugs: ["hiking", "trekking", "mountain-tours"],
    draft: {
      difficulty: "medium",
      duration_hours: "8",
      format: "group",
      included: lines("Гид", "Трансфер", "Перекус в пути"),
      not_included: lines("Личные расходы"),
      what_to_bring: lines(
        "Треккинговая обувь",
        "Рюкзак 20–30 л",
        "Вода, 1,5 л",
        "Ветровка",
        "Головной убор",
        "Солнцезащитный крем",
        "Перекус",
      ),
    },
  },
  {
    id: "jeep",
    emoji: "🚙",
    title: "Джип-тур",
    hint: "Маршрут, остановки",
    categorySlugs: ["jeep-tours", "jeep", "auto-tours", "mountain-tours"],
    draft: {
      difficulty: "easy",
      duration_hours: "10",
      format: "group",
      included: lines("Внедорожник с водителем", "Топливо", "Гид"),
      not_included: lines("Обед", "Личные расходы"),
      what_to_bring: lines(
        "Удобная одежда",
        "Тёплая кофта",
        "Солнцезащитные очки",
        "Вода",
        "Наличные на перекусы",
      ),
    },
  },
  {
    id: "city",
    emoji: "🏙",
    title: "По городу",
    hint: "Как проходит день",
    categorySlugs: ["city-tours", "city", "excursions"],
    draft: {
      difficulty: "easy",
      duration_hours: "4",
      format: "group",
      included: lines("Гид", "Входные билеты"),
      not_included: lines("Обед", "Такси"),
      what_to_bring: lines("Удобная обувь", "Вода", "Головной убор"),
    },
  },
  {
    id: "ethno",
    emoji: "🪶",
    title: "Этно и культура",
    hint: "Мастер-классы, юрты",
    categorySlugs: ["nomad-life", "ethno", "culture"],
    draft: {
      difficulty: "easy",
      duration_hours: "8",
      format: "group",
      included: lines("Гид", "Мастер-класс", "Национальный обед", "Трансфер"),
      not_included: lines("Сувениры"),
      what_to_bring: lines("Удобная одежда", "Фотоаппарат", "Наличные на сувениры"),
    },
  },
  {
    id: "winter",
    emoji: "❄️",
    title: "Зимний тур",
    hint: "Тёплые вещи, лыжи",
    categorySlugs: ["winter-tours", "winter", "ski"],
    draft: {
      difficulty: "medium",
      duration_hours: "8",
      format: "group",
      included: lines("Гид", "Трансфер", "Горячий чай"),
      not_included: lines("Прокат снаряжения", "Личные расходы"),
      what_to_bring: lines(
        "Термобельё",
        "Тёплая куртка и штаны",
        "Тёплые перчатки и шапка",
        "Зимняя обувь",
        "Солнцезащитные очки",
        "Термос",
      ),
    },
  },
];

/** A template's texts in another language: the lists line by line, the program's day titles. */
type TemplateText = {
  title: string;
  hint: string;
  included: string[];
  not_included: string[];
  what_to_bring: string[];
  days?: string[];
};

const TEMPLATE_TEXTS: Record<Exclude<SiteLang, "ru">, Record<TourTemplateId, TemplateText>> = {
  en: {
    horse: {
      title: "Horse riding tour",
      hint: "What to bring, day-by-day program",
      included: [
        "Horse and riding gear",
        "Guide",
        "Nights in a yurt",
        "Meals as per the program",
        "Transfer from Bishkek and back",
      ],
      not_included: ["Personal expenses", "Alcohol"],
      what_to_bring: [
        "Comfortable riding trousers",
        "Warm jacket and hat",
        "Raincoat",
        "Sunscreen and sunglasses",
        "Sun hat",
        "Headlamp",
        "Personal first aid kit",
        "Cash",
      ],
      days: ["Drive and meeting the horses", "Crossing the pass", "Return"],
    },
    trek: {
      title: "Trekking",
      hint: "Gear, difficulty",
      included: ["Guide", "Transfer", "Snacks on the trail"],
      not_included: ["Personal expenses"],
      what_to_bring: [
        "Hiking boots",
        "Backpack, 20–30 L",
        "Water, 1.5 L",
        "Windbreaker",
        "Sun hat",
        "Sunscreen",
        "Snacks",
      ],
    },
    jeep: {
      title: "Jeep tour",
      hint: "Route, stops",
      included: ["4x4 with a driver", "Fuel", "Guide"],
      not_included: ["Lunch", "Personal expenses"],
      what_to_bring: [
        "Comfortable clothes",
        "Warm sweater",
        "Sunglasses",
        "Water",
        "Cash for snacks",
      ],
    },
    city: {
      title: "City tour",
      hint: "How the day goes",
      included: ["Guide", "Entrance tickets"],
      not_included: ["Lunch", "Taxi"],
      what_to_bring: ["Comfortable shoes", "Water", "Sun hat"],
    },
    ethno: {
      title: "Ethno and culture",
      hint: "Workshops, yurts",
      included: ["Guide", "Workshop", "Traditional lunch", "Transfer"],
      not_included: ["Souvenirs"],
      what_to_bring: ["Comfortable clothes", "Camera", "Cash for souvenirs"],
    },
    winter: {
      title: "Winter tour",
      hint: "Warm clothes, skis",
      included: ["Guide", "Transfer", "Hot tea"],
      not_included: ["Gear rental", "Personal expenses"],
      what_to_bring: [
        "Thermal underwear",
        "Warm jacket and trousers",
        "Warm gloves and hat",
        "Winter boots",
        "Sunglasses",
        "Thermos",
      ],
    },
  },
  ky: {
    horse: {
      title: "Ат менен тур",
      hint: "Эмне алуу керек, күн сайын программа",
      included: [
        "Ат жана ат жабдыктары",
        "Гид-жол көрсөтүүчү",
        "Боз үйдө түнөө",
        "Программа боюнча тамак",
        "Бишкектен барып-келүү трансфери",
      ],
      not_included: ["Жеке чыгымдар", "Алкоголь"],
      what_to_bring: [
        "Ат минүүгө ыңгайлуу шым",
        "Жылуу куртка жана баш кийим",
        "Жамгырдан сактоочу плащ",
        "Күндөн коргоочу крем жана көз айнек",
        "Баш кийим",
        "Маңдайга тагылуучу фонарь",
        "Жеке дары кутуча",
        "Накталай акча",
      ],
      days: ["Жол жана аттар менен таанышуу", "Ашуудан өтүү", "Кайтуу"],
    },
    trek: {
      title: "Треккинг",
      hint: "Жабдыктар, татаалдыгы",
      included: ["Гид", "Трансфер", "Жолдо жеңил тамак"],
      not_included: ["Жеке чыгымдар"],
      what_to_bring: [
        "Треккинг бут кийими",
        "Рюкзак 20–30 л",
        "Суу, 1,5 л",
        "Шамалдан сактоочу куртка",
        "Баш кийим",
        "Күндөн коргоочу крем",
        "Жеңил тамак",
      ],
    },
    jeep: {
      title: "Джип-тур",
      hint: "Маршрут, токтоочу жерлер",
      included: ["Айдоочусу менен жол тандабас унаа", "Күйүүчү май", "Гид"],
      not_included: ["Түшкү тамак", "Жеке чыгымдар"],
      what_to_bring: [
        "Ыңгайлуу кийим",
        "Жылуу свитер",
        "Күндөн коргоочу көз айнек",
        "Суу",
        "Жеңил тамакка накталай акча",
      ],
    },
    city: {
      title: "Шаар боюнча",
      hint: "Күн кандай өтөт",
      included: ["Гид", "Кирүү билеттери"],
      not_included: ["Түшкү тамак", "Такси"],
      what_to_bring: ["Ыңгайлуу бут кийим", "Суу", "Баш кийим"],
    },
    ethno: {
      title: "Этно жана маданият",
      hint: "Мастер-класстар, боз үйлөр",
      included: ["Гид", "Мастер-класс", "Улуттук түшкү тамак", "Трансфер"],
      not_included: ["Сувенирлер"],
      what_to_bring: ["Ыңгайлуу кийим", "Фотоаппарат", "Сувенирлерге накталай акча"],
    },
    winter: {
      title: "Кышкы тур",
      hint: "Жылуу кийим, лыжа",
      included: ["Гид", "Трансфер", "Ысык чай"],
      not_included: ["Жабдыктарды ижарага алуу", "Жеке чыгымдар"],
      what_to_bring: [
        "Термо ич кийим",
        "Жылуу куртка жана шым",
        "Жылуу кол кап жана баш кийим",
        "Кышкы бут кийим",
        "Күндөн коргоочу көз айнек",
        "Термос",
      ],
    },
  },
};

/** The templates in a language: the same kinds, lengths and difficulty, the texts translated. */
export function tourTemplates(lang: SiteLang): readonly TourTemplate[] {
  if (lang === "ru") return TOUR_TEMPLATES;
  const texts = TEMPLATE_TEXTS[lang];
  return TOUR_TEMPLATES.map((tpl) => {
    const x = texts[tpl.id];
    return {
      ...tpl,
      title: x.title,
      hint: x.hint,
      draft: {
        ...tpl.draft,
        included: lines(...x.included),
        not_included: lines(...x.not_included),
        what_to_bring: lines(...x.what_to_bring),
        ...(x.days ? { days: x.days.map((title) => ({ title, description: "" })) } : {}),
      },
    };
  });
}

export function tourTemplate(
  id: string | null | undefined,
  lang: SiteLang = "ru",
): TourTemplate | undefined {
  return tourTemplates(lang).find((t) => t.id === id);
}

/**
 * The draft with a template on it: its lists, difficulty, length, format,
 * program frame and tour type. What the organizer has already written stays.
 */
export function applyTemplate(
  draft: TourDraft,
  tpl: TourTemplate,
  categories: readonly { id: string; slug: string | null }[],
): TourDraft {
  const category = tpl.categorySlugs
    .map((slug) => categories.find((c) => c.slug === slug))
    .find((c) => !!c);
  const keep = (mine: string, theirs: string) => (mine.trim() ? mine : theirs);
  const hasProgram = draft.days.some((d) => d.title.trim() || d.description.trim());
  return {
    ...draft,
    difficulty: tpl.draft.difficulty,
    duration_hours: keep(draft.duration_hours, tpl.draft.duration_hours),
    format: tpl.draft.format,
    included: keep(draft.included, tpl.draft.included),
    not_included: keep(draft.not_included, tpl.draft.not_included),
    what_to_bring: keep(draft.what_to_bring, tpl.draft.what_to_bring),
    days: !hasProgram && tpl.draft.days ? tpl.draft.days : draft.days,
    category_ids: draft.category_ids.length === 0 && category ? [category.id] : draft.category_ids,
  };
}
