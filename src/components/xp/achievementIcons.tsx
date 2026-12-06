import type { ComponentType, ReactNode, SVGProps } from "react";
import type { AchievementCode } from "@/lib/leagues";

/*
 * The 24 achievement icons (spec section 7), drawn for the site's design system:
 * outline on a 24 px grid, 1.75 stroke, round caps and joins, in currentColor —
 * the badge colors them by rarity, or grey when the achievement is locked.
 */

export type AchievementIcon = ComponentType<SVGProps<SVGSVGElement>>;

function Glyph({ children, ...props }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.75}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...props}
    >
      {children}
    </svg>
  );
}

const glyph = (children: ReactNode): AchievementIcon =>
  function Icon(props) {
    return <Glyph {...props}>{children}</Glyph>;
  };

export const ACHIEVEMENT_ICONS: Record<AchievementCode, AchievementIcon> = {
  // Первый шаг — a hiking boot.
  first_tour: glyph(
    <>
      <path d="M6 3.5h5v6l5.2 2.4c2 .9 3.8 2.3 3.8 4.6v2H6Z" />
      <path d="M4.5 18.5v2h16v-2" />
      <path d="M11 7h2M11 10h3" />
    </>,
  ),
  // Бывалый — a backpack.
  tours_5: glyph(
    <>
      <path d="M6.5 10a5.5 5.5 0 0 1 11 0v9a2 2 0 0 1-2 2h-7a2 2 0 0 1-2-2Z" />
      <path d="M10 4.8V4a2 2 0 0 1 4 0v.8" />
      <path d="M6.5 12h11" />
      <path d="M9.5 15h5v3h-5Z" />
    </>,
  ),
  // Свой в горах — a range under the sun.
  tours_20: glyph(
    <>
      <path d="M2.5 19.5 9 9l4 6.2 2.5-3.7 6 8Z" />
      <path d="M7.2 11.9 9 13l1.7-1.1" />
      <circle cx="17.5" cy="5.5" r="2" />
    </>,
  ),
  // Три области — a map folded in three.
  regions_3: glyph(
    <>
      <path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20Z" />
      <path d="M9 4v13.5M15 6.5V20" />
    </>,
  ),
  // Весь Кыргызстан — the tunduk, the crown of a yurt.
  regions_all: glyph(
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M8.6 4.2c1.6 5 1.6 10.6 0 15.6M12 3.5v17M15.4 4.2c-1.6 5-1.6 10.6 0 15.6" />
      <path d="M4.2 8.6c5 1.6 10.6 1.6 15.6 0M3.5 12h17M4.2 15.4c5-1.6 10.6-1.6 15.6 0" />
    </>,
  ),
  // Жемчужина (Иссык-Куль) — a pearl in its shell.
  issyk_kul: glyph(
    <>
      <path d="M3 13.5h18c0 4-4 7-9 7s-9-3-9-7Z" />
      <path d="M8 13.5v5.9M12 13.5v7M16 13.5v5.9" />
      <circle cx="12" cy="8.3" r="3.2" />
      <path d="M10.7 7.5a1.5 1.5 0 0 1 1-1" />
    </>,
  ),
  // Небесное озеро (Сон-Куль) — night over the water.
  son_kul: glyph(
    <>
      <path d="M15 3.5a4.5 4.5 0 1 0 5.5 5.5A3.6 3.6 0 0 1 15 3.5Z" />
      <path d="M6 4v3M4.5 5.5h3" />
      <path d="M3 15.5c1.5 0 1.5-1 3-1s1.5 1 3 1 1.5-1 3-1 1.5 1 3 1 1.5-1 3-1 1.5 1 3 1" />
      <path d="M5.5 19.5c1.1 0 1.1-.8 2.2-.8s1.1.8 2.2.8 1.1-.8 2.2-.8 1.1.8 2.2.8 1.1-.8 2.2-.8 1.1.8 2.2.8" />
    </>,
  ),
  // Выше облаков (3000+) — a summit above a cloud.
  alt_3000: glyph(
    <>
      <path d="M3 14.5 9.5 4l3.8 6.2L15.5 7l5.5 7.5" />
      <path d="M7.5 20.5h10a2.75 2.75 0 0 0 .2-5.5 4 4 0 0 0-7.7-.8 3.2 3.2 0 0 0-2.5 6.3Z" />
    </>,
  ),
  // Четырёхтысячник — two summits with snow.
  alt_4000: glyph(
    <>
      <path d="M2.5 20 10 6l3.5 6.2L16 9l5.5 11Z" />
      <path d="M7.6 10.5l1.4 1.1 1-1.1 1.2 1.2 1.2-.8" />
    </>,
  ),
  // Пятитысячник — one sharp peak under a star.
  alt_5000: glyph(
    <>
      <path d="M3 20.5 11 4.5l8 16Z" />
      <path d="M8 10.5l1.5 1.1 1.5-1.2 1.5 1.3 1.5-1.1" />
      <path d="M19 3v3.5M17.25 4.75h3.5" />
    </>,
  ),
  // Пик Ленина — a flag on the summit.
  lenin_peak: glyph(
    <>
      <path d="M2.5 20.5 11 8l3.4 4.6L16.5 10l5 10.5Z" />
      <path d="M11 8V2.5h5l-1.3 1.6L16 5.7h-5" />
    </>,
  ),
  // Зимний ходок — a snowflake.
  winter: glyph(
    <>
      <path d="M12 2.5v19M3.77 7.25l16.46 9.5M3.77 16.75l16.46-9.5" />
      <path d="M14.4 3.8 12 6 9.6 3.8M6.1 5.82 6.8 9l-3.1.98M3.7 14.02l3.1.98-.7 3.18M9.6 20.2 12 18l2.4 2.2M17.9 18.18 17.2 15l3.1-.98M20.3 9.98 17.2 9l.7-3.18" />
    </>,
  ),
  // Под звёздами — a tent and a star.
  tent: glyph(
    <>
      <path d="M2.5 20.5h19" />
      <path d="M4 20.5 12 7l8 13.5" />
      <path d="M10.4 4.3 12 7l1.6-2.7" />
      <path d="M9.3 20.5 12 15l2.7 5.5" />
      <path d="M19 3v3M17.5 4.5h3" />
    </>,
  ),
  // Голос путешественника — a speech bubble with a star.
  reviewer: glyph(
    <>
      <path d="M4 4.5h16A1.5 1.5 0 0 1 21.5 6v9.5A1.5 1.5 0 0 1 20 17h-9.5l-4.5 3.5V17H4a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 4 4.5Z" />
      <path d="M12 7.9l.85 2.23 2.38.12-1.85 1.5.62 2.3L12 12.75l-2 1.3.62-2.3-1.85-1.5 2.38-.12Z" />
    </>,
  ),
  // Фотограф — a camera.
  photographer: glyph(
    <>
      <path d="M3 8.5A1.5 1.5 0 0 1 4.5 7H7l1.6-2.5h6.8L17 7h2.5A1.5 1.5 0 0 1 21 8.5v10a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5Z" />
      <circle cx="12" cy="13.2" r="3.6" />
      <circle cx="17.7" cy="10" r=".5" />
    </>,
  ),
  // Чемпион — a cup.
  champion: glyph(
    <>
      <path d="M8 3.5h8v5.5a4 4 0 0 1-8 0Z" />
      <path d="M8 5.5H5.5a2.6 2.6 0 0 0 2.7 4M16 5.5h2.5a2.6 2.6 0 0 1-2.7 4" />
      <path d="M12 13v3.5" />
      <path d="M8 20.5h8M9.5 20.5l.5-4h4l.5 4" />
    </>,
  ),
  // Проводник — a compass.
  inviter: glyph(
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M15.3 8.7l-1.9 4.7-4.7 1.9 1.9-4.7Z" />
      <path d="M12 3.5v1.6M12 18.9v1.6M3.5 12h1.6M18.9 12h1.6" />
    </>,
  ),
  // Вожак — the one in front of the group.
  group_leader: glyph(
    <>
      <circle cx="12" cy="7.5" r="2.7" />
      <path d="M7.3 19.5a4.7 4.7 0 0 1 9.4 0" />
      <circle cx="5.3" cy="9.6" r="1.9" />
      <path d="M2.5 17.8a3.2 3.2 0 0 1 4.4-3" />
      <circle cx="18.7" cy="9.6" r="1.9" />
      <path d="M21.5 17.8a3.2 3.2 0 0 0-4.4-3" />
    </>,
  ),
  // На поле боя — a flag planted in the ground.
  battle_join: glyph(
    <>
      <path d="M6 21V3.5" />
      <path d="M6 4.5h12l-2.4 3.5L18 11.5H6" />
      <path d="M3 21h6" />
    </>,
  ),
  // Десятка сезона — the podium.
  season_top10: glyph(
    <>
      <path d="M2.5 20.5h19" />
      <path d="M4 20.5v-6h5.3v6M9.3 20.5V9.5h5.4v11M14.7 20.5v-8H20v8" />
      <path d="M12 3.5v3M10.5 5h3" />
    </>,
  ),
  // Защитник области — a shield with a star.
  season_champion: glyph(
    <>
      <path d="M12 2.8 19.5 5.5v5.8c0 4.6-3.2 8.3-7.5 9.9-4.3-1.6-7.5-5.3-7.5-9.9V5.5Z" />
      <path d="M12 7.8l.91 2.35 2.51.14-1.95 1.59.65 2.43L12 12.95l-2.12 1.36.65-2.43-1.95-1.59 2.51-.14Z" />
    </>,
  ),
  // Область-победитель — a crown.
  region_winner: glyph(
    <>
      <path d="M3.5 8l4.3 3.8L12 5l4.2 6.8L20.5 8l-1.8 10H5.3Z" />
      <path d="M5.5 21h13" />
    </>,
  ),
  // Первопроходец — a signpost.
  pioneer: glyph(
    <>
      <path d="M12 21.5v-19" />
      <path d="M12 4.5h6.5l2 2.25-2 2.25H12" />
      <path d="M12 11H5.5l-2 2.25 2 2.25H12" />
      <path d="M9 21.5h6" />
    </>,
  ),
  // Легенда Тянь-Шаня — the paw of a snow leopard.
  legend: glyph(
    <>
      <path d="M12 12c-2.6 0-5.2 2.7-5.2 5.2 0 1.8 1.2 2.9 2.7 2.9 1 0 1.7-.5 2.5-.5s1.5.5 2.5.5c1.5 0 2.7-1.1 2.7-2.9 0-2.5-2.6-5.2-5.2-5.2Z" />
      <ellipse cx="5.6" cy="10.4" rx="1.6" ry="2.1" transform="rotate(-22 5.6 10.4)" />
      <ellipse cx="9.4" cy="6.2" rx="1.7" ry="2.3" transform="rotate(-8 9.4 6.2)" />
      <ellipse cx="14.6" cy="6.2" rx="1.7" ry="2.3" transform="rotate(8 14.6 6.2)" />
      <ellipse cx="18.4" cy="10.4" rx="1.6" ry="2.1" transform="rotate(22 18.4 10.4)" />
    </>,
  ),
};

/** A medal: for a code the catalog added before it got an icon of its own. */
export const FallbackAchievementIcon: AchievementIcon = glyph(
  <>
    <circle cx="12" cy="14.5" r="5.5" />
    <path d="M8.6 10.2 6 3.5h4l2 4.5 2-4.5h4l-2.6 6.7" />
    <path d="M12 12v5M10 14.5h4" />
  </>,
);

export const achievementIcon = (code: string): AchievementIcon =>
  Object.hasOwn(ACHIEVEMENT_ICONS, code)
    ? ACHIEVEMENT_ICONS[code as AchievementCode]
    : FallbackAchievementIcon;
