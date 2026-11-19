import type { TourDraft } from "@/lib/tours";

/**
 * «Из шаблона» (docs/tour-wizard.md): the start of the tour wizard fills what
 * every tour of a kind repeats — what is included, what to bring, the
 * difficulty, the length and the frame of the program. The organizer edits
 * it to their own; nothing here is sent anywhere until they save.
 * In Russian, like the rest of the organizer's cabinet.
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

export const TOUR_TEMPLATES: readonly TourTemplate[] = [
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

export function tourTemplate(id: string | null | undefined): TourTemplate | undefined {
  return TOUR_TEMPLATES.find((t) => t.id === id);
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
