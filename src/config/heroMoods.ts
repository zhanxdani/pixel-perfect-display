/**
 * Home hero moods — the single place to change hero photos, captions and
 * the catalog filters each mood opens. catalogQuery / placeHref use the
 * real /tours parameters (see src/lib/catalog.ts): category (one id),
 * max_hours, q. The catalog has no location parameter, so places use q.
 */
export type HeroMood = {
  key: "mountains" | "lakes" | "nomad" | "oneday";
  label: string;
  subtitle: string;
  imageUrl: string;
  imageAlt: string;
  placeLabel: string;
  placeHref: string;
  catalogQuery: string;
};

const unsplash = (id: string) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=2400&q=80`;
const q = (place: string) => `/tours?q=${encodeURIComponent(place)}`;

export const HERO_MOODS: readonly HeroMood[] = [
  {
    key: "mountains",
    label: "Горы",
    subtitle: "Пики и ущелья",
    imageUrl: unsplash("photo-1484507842654-d54de2d07723"),
    imageAlt: "Заснеженные пики Тянь-Шаня в ущелье Ала-Арча",
    placeLabel: "Ала-Арча, Чуйская область",
    placeHref: q("Ала-Арча"),
    catalogQuery: "category=998c3112-6685-4a03-b5ca-c1c606977e6b", // Горные туры
  },
  {
    key: "lakes",
    label: "Озёра",
    subtitle: "Бирюзовая вода",
    imageUrl: unsplash("photo-1727460458279-0d0392190b1f"),
    imageAlt: "Озеро Сон-Куль и юрты на берегу",
    placeLabel: "Сон-Куль, Нарынская область",
    placeHref: q("Сон-Куль"),
    catalogQuery: "category=82b6b7c4-a376-48a7-a066-45b8c9b20e9b", // Озёра
  },
  {
    key: "nomad",
    label: "Кочевая жизнь",
    subtitle: "Юрты и кони",
    imageUrl: unsplash("photo-1568648523033-eee84d92a0f8"),
    imageAlt: "Кони и юрточный лагерь у Сон-Куля",
    placeLabel: "Юрты у Сон-Куля, Нарынская область",
    placeHref: q("Сон-Куль"),
    // The catalog filters by one category; Конные туры (Культурный туризм: 4b00e87d-…).
    catalogQuery: "category=8888bb55-e06e-4678-8eb5-f139d074a0a9",
  },
  {
    key: "oneday",
    label: "Один день",
    subtitle: "Вернуться к ужину",
    imageUrl: unsplash("photo-1691219571875-edbc9ae22c50"),
    imageAlt: "Красные скалы каньона Сказка",
    placeLabel: "Каньон Сказка, Иссык-Кульская область",
    placeHref: q("Сказка"),
    catalogQuery: "max_hours=24",
  },
];
