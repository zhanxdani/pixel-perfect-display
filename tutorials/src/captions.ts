/*
 * Captions of every video by language. UI labels are quoted «like in the
 * app» and must exist in src/i18n/ru.ts (scripts/check-strings.ts checks).
 * Only Russian is filled; English and Kyrgyz are TODO (the recordings for
 * them would use the /en and /ky routes).
 */
export type Lang = "ru" | "en" | "ky";

export type StepCaption = { title: string; subtitle?: string; note?: string };

export type VideoCaptions = {
  /** The title on the intro card and the chapter card. */
  title: string;
  /** The result line of the outro. */
  outro: string;
  /** Optional aside card before the recording (3–4 s). */
  aside?: { title: string; text: string };
  steps: Record<string, StepCaption>;
};

export const SITE = "tourricon.app";
export const SUPPORT = "support@tourricon.app";

export const common = {
  ru: {
    stepOf: "Шаг {n} из {total}",
    chapter: "{n} / {total}",
    seriesTitle: "Tourricon — как пользоваться",
    outroSite: SITE,
    outroSupport: SUPPORT,
  },
  en: { stepOf: "Step {n} of {total}", chapter: "{n} / {total}", seriesTitle: "Tourricon — how it works", outroSite: SITE, outroSupport: SUPPORT },
  ky: { stepOf: "{total} кадамдын {n}-си", chapter: "{n} / {total}", seriesTitle: "Tourricon — кантип колдонуу керек", outroSite: SITE, outroSupport: SUPPORT },
} as const satisfies Record<Lang, Record<string, string>>;

const ru: Record<string, VideoCaptions> = {
  "T0-Register": {
    title: "Как зарегистрироваться",
    outro: "Готово! Аккаунт создан",
    steps: {
      open: { title: "Откройте tourricon.app", subtitle: "Нажмите «Войти» или «Профиль»" },
      role: {
        title: "Выберите, кто вы",
        subtitle: "Хочу путешествовать или Хочу проводить туры",
        note: "Это один аккаунт — переключиться можно в любой момент",
      },
      form: { title: "Заполните имя, email и пароль", subtitle: "Пароль — минимум 8 символов" },
      confirm: { title: "Подтвердите email", subtitle: "Откройте ссылку из письма" },
    },
  },
  "T1-FindTour": {
    title: "Как найти интересный тур",
    outro: "Подходящие туры — в одном списке",
    steps: {
      tab: { title: "Вкладка «Поиск»", subtitle: "Все туры по Кыргызстану" },
      search: { title: "Ищите по названию или месту", subtitle: "Например, Сон-Куль" },
      regions: { title: "Выберите регион на схеме", subtitle: "Можно отметить несколько" },
      filters: { title: "Уточните фильтры", subtitle: "Тип тура, длительность, цена, рейтинг" },
      sort: { title: "Отсортируйте результаты", subtitle: "Сначала дешевле или с высоким рейтингом" },
    },
  },
  "T2-TourCard": {
    title: "Как посмотреть подробности тура",
    outro: "Всё о туре — до отправки заявки",
    steps: {
      card: { title: "Нажмите на карточку тура", subtitle: "Фото можно листать прямо в списке" },
      gallery: { title: "Галерея", subtitle: "Нажмите на фото, чтобы открыть его на весь экран" },
      facts: { title: "Главное — сразу видно", subtitle: "Длительность, группа, сложность, старт" },
      program: { title: "Программа по дням", subtitle: "Включено, не включено, что взять с собой" },
      reviews: { title: "Отзывы и организатор", subtitle: "Кто проводит тур и что пишут туристы" },
    },
  },
  "T3-SendRequest": {
    title: "Как отправить заявку организатору",
    outro: "Готово! Заявка у организатора",
    aside: {
      title: "Перед первой заявкой",
      text: "Заполните профиль: имя, фамилия, никнейм и фото",
    },
    steps: {
      cta: { title: "Нажмите «Оставить заявку»", subtitle: "Кнопка внизу страницы тура" },
      date: { title: "Выберите дату и число людей", subtitle: "Сумма считается сразу" },
      phone: { title: "Оставьте телефон и комментарий", subtitle: "Организатор свяжется с вами" },
      send: { title: "Отправьте заявку", subtitle: "Ответ — в течение 48 часов" },
      status: { title: "Следите за статусом", subtitle: "Вкладка «Поездки»" },
    },
  },
  "T4-AddTour": {
    title: "Как организатору добавить тур",
    outro: "Тур отправлен на проверку",
    steps: {
      mode: { title: "Перейдите в режим организатора", subtitle: "Один аккаунт — два режима" },
      create: { title: "Нажмите «Создать тур»", subtitle: "Вкладка «Туры»" },
      main: { title: "Основное", subtitle: "Название, описание, категории, места" },
      photos: { title: "Фото", subtitle: "Первое фото — обложка" },
      logistics: { title: "Формат и логистика", subtitle: "Цена, длительность, группа" },
      program: { title: "Программа по дням", subtitle: "Добавить день" },
      submit: {
        title: "Отправьте на модерацию",
        subtitle: "После проверки тур появится в каталоге",
        note: "Нужен подключённый Telegram — в него приходят заявки",
      },
    },
  },
  "T5-ManageTours": {
    title: "Как редактировать туры и управлять заявками",
    outro: "Все заявки — под контролем",
    steps: {
      list: { title: "Мои туры", subtitle: "Статусы: черновик, на модерации, опубликован" },
      edit: { title: "Редактирование", subtitle: "Изменить цену или описание" },
      requests: { title: "Вкладка «Заявки»", subtitle: "Новые заявки — с отметкой" },
      open: { title: "Откройте заявку", subtitle: "Дата, участники, контакты туриста" },
      decide: { title: "Примите или отклоните", subtitle: "Турист сразу увидит статус" },
      contact: { title: "Свяжитесь с туристом", subtitle: "WhatsApp — в один тап" },
    },
  },
};

export const captions: Record<Lang, Record<string, VideoCaptions>> = {
  ru,
  // TODO: English and Kyrgyz captions (recordings on /en and /ky routes).
  en: {},
  ky: {},
};

export const VIDEO_IDS = [
  "T0-Register",
  "T1-FindTour",
  "T2-TourCard",
  "T3-SendRequest",
  "T4-AddTour",
  "T5-ManageTours",
] as const;
export type VideoId = (typeof VIDEO_IDS)[number];

export function captionsFor(lang: Lang, id: VideoId): VideoCaptions {
  return captions[lang][id] ?? ru[id]!;
}

export const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));
