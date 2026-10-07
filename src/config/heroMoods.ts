/**
 * The built-in home hero moods. Admins edit the hero in the admin panel
 * (/admin/hero, docs/home-hero.md); these are shown while nothing is saved
 * there, and the editor starts from them. catalogQuery / placeHref use the
 * real /tours parameters (see src/lib/catalog.ts): category (one id),
 * max_hours, q. The catalog has no location parameter, so places use q.
 */
export type HeroMood = {
  /** Stable name for analytics; built-in moods: mountains, lakes, nomad, oneday. */
  key: string;
  label: string;
  subtitle: string;
  imageUrl: string;
  imageAlt: string;
  placeLabel: string;
  placeHref: string;
  catalogQuery: string;
  /** The English page's texts; placeQuery is the catalog search for the place. */
  en: { label: string; subtitle: string; imageAlt: string; placeLabel: string; placeQuery: string };
};

const unsplash = (id: string) =>
  `https://images.unsplash.com/${id}?auto=format&fit=crop&w=2400&q=80`;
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
    en: {
      label: "Mountains",
      subtitle: "Peaks and gorges",
      imageAlt: "Snow-capped Tian Shan peaks in Ala-Archa Gorge",
      placeLabel: "Ala-Archa, Chuy Region",
      placeQuery: "Ala-Archa",
    },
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
    en: {
      label: "Lakes",
      subtitle: "Turquoise water",
      imageAlt: "Son-Kul Lake with yurts on the shore",
      placeLabel: "Son-Kul, Naryn Region",
      placeQuery: "Son-Kul",
    },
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
    en: {
      label: "Nomad life",
      subtitle: "Yurts and horses",
      imageAlt: "Horses and a yurt camp at Son-Kul",
      placeLabel: "Yurts at Son-Kul, Naryn Region",
      placeQuery: "Son-Kul",
    },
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
    en: {
      label: "One day",
      subtitle: "Back by dinner",
      imageAlt: "The red rocks of Skazka Canyon",
      placeLabel: "Skazka Canyon, Issyk-Kul Region",
      placeQuery: "Skazka",
    },
  },
];
