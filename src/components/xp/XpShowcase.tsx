import {
  ACHIEVEMENT_RARITIES,
  DEFAULT_LEAGUES,
  LEAGUE_CODES,
  type AchievementCode,
  type AchievementRarity,
} from "@/lib/leagues";
import { AchievementBadge } from "./AchievementBadge";
import { LeagueAvatarFrame } from "./LeagueAvatarFrame";
import { ExperiencedBadge, LeagueBadge } from "./LeagueBadge";
import { XpProgress } from "./XpProgress";

// The starting set of spec section 7, for the showcase only: the site reads
// names and conditions from get_xp_catalog (task 1).
const ACHIEVEMENTS: [AchievementCode, string, string, AchievementRarity][] = [
  ["first_tour", "Первый шаг", "первый пройденный тур", "common"],
  ["tours_5", "Бывалый", "5 пройденных туров", "common"],
  ["tours_20", "Свой в горах", "20 пройденных туров", "rare"],
  ["regions_3", "Три области", "туры в 3 областях", "common"],
  ["regions_all", "Весь Кыргызстан", "туры во всех 7 областях", "legendary"],
  ["issyk_kul", "Жемчужина", "тур или заявка у Иссык-Куля", "common"],
  ["son_kul", "Небесное озеро", "Сон-Куль (тур или заявка)", "rare"],
  ["alt_3000", "Выше облаков", "высота 3000+", "common"],
  ["alt_4000", "Четырёхтысячник", "высота 4000+", "rare"],
  ["alt_5000", "Пятитысячник", "высота 5000+", "epic"],
  ["lenin_peak", "Пик Ленина", "одобренная заявка на пик Ленина (7134)", "legendary"],
  ["winter", "Зимний ходок", "зимний тур или поход", "rare"],
  ["tent", "Под звёздами", "ночёвка в палатке (заявка) или многодневный тур", "common"],
  ["reviewer", "Голос путешественника", "5 отзывов", "common"],
  ["photographer", "Фотограф", "работа в конкурсе прошла модерацию", "common"],
  ["champion", "Чемпион", "1–3 место в конкурсе", "epic"],
  ["inviter", "Проводник", "3 приглашённых друга прошли тур", "rare"],
  ["group_leader", "Вожак", "собрал поездку вместе, и она состоялась", "common"],
  ["battle_join", "На поле боя", "вышел на батл", "common"],
  ["season_top10", "Десятка сезона", "топ-10 своей области по итогу сезона", "rare"],
  ["season_champion", "Защитник области", "топ-1 своей области по итогу сезона", "epic"],
  ["region_winner", "Область-победитель", "моя область выиграла сезон", "rare"],
  ["pioneer", "Первопроходец", "среди первых 100 участников батла", "rare"],
  ["legend", "Легенда Тянь-Шаня", "лига «Легенда Тянь-Шаня»", "legendary"],
];

function Avatar({ testId }: { testId: string }) {
  return (
    <span
      data-testid={testId}
      className="inline-flex size-16 items-center justify-center rounded-full bg-secondary font-semibold text-secondary-foreground"
    >
      АК
    </span>
  );
}

function Leagues({ theme }: { theme: "light" | "dark" }) {
  return (
    <section
      data-theme-sample={theme}
      className={
        theme === "dark"
          ? "dark space-y-6 rounded-2xl bg-foreground p-6 text-background"
          : "space-y-6 rounded-2xl border bg-card p-6"
      }
    >
      <h2 className="font-semibold">{theme === "dark" ? "Тёмная тема" : "Светлая тема"}</h2>
      <div className="flex flex-wrap gap-2">
        {LEAGUE_CODES.map((code) => (
          <LeagueBadge key={code} league={code} />
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {LEAGUE_CODES.map((code) => (
          <LeagueBadge key={code} league={code} size="sm" />
        ))}
        {LEAGUE_CODES.map((code) => (
          <LeagueBadge key={`${code}-mark`} league={code} size="sm" showName={false} />
        ))}
      </div>
      <div data-testid="frames" className="flex flex-wrap gap-6">
        {LEAGUE_CODES.map((code) => (
          <LeagueAvatarFrame key={code} league={code} size={64}>
            <Avatar testId="avatar-framed" />
          </LeagueAvatarFrame>
        ))}
      </div>
      {/* A 64 px avatar in a 40 px frame: it takes the frame's size. */}
      <div data-testid="frames-small" className="flex flex-wrap gap-4">
        {LEAGUE_CODES.map((code) => (
          <LeagueAvatarFrame key={code} league={code} size={40}>
            <Avatar testId="avatar-small" />
          </LeagueAvatarFrame>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {LEAGUE_CODES.map((code) => (
          <ExperiencedBadge key={code} league={code} leagues={DEFAULT_LEAGUES} />
        ))}
      </div>
      <div data-testid="rarities" className="flex flex-wrap gap-4">
        {ACHIEVEMENT_RARITIES.map((rarity) => (
          <AchievementBadge key={rarity} code="alt_4000" rarity={rarity} size="sm" title={rarity} />
        ))}
      </div>
      <div data-testid="progress-sample" className="max-w-sm">
        <XpProgress total={1420} leagues={DEFAULT_LEAGUES} />
      </div>
    </section>
  );
}

/** The dev-only showcase of the XP components (/dev/xp, e2e/xp-components.spec.ts). */
export function XpShowcase() {
  return (
    <main data-testid="xp-showcase" className="mx-auto max-w-page space-y-8 px-4 py-10">
      <h1 className="text-2xl font-semibold">Лиги и достижения — витрина</h1>
      <Leagues theme="light" />
      <Leagues theme="dark" />

      <section className="space-y-4 rounded-2xl border bg-card p-6">
        <h2 className="font-semibold">Аватар без рамки и прогресс</h2>
        <Avatar testId="avatar-plain" />
        <div className="grid max-w-sm gap-4">
          {[0, 1420, 4999, 12000].map((total) => (
            <div key={total} data-testid={`progress-${total}`}>
              <p className="mb-1 text-sm font-medium">{total} XP</p>
              <XpProgress total={total} leagues={DEFAULT_LEAGUES} />
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-4 rounded-2xl border bg-card p-6">
        <h2 className="font-semibold">Достижения</h2>
        <div
          data-testid="achievements"
          className="grid grid-cols-4 gap-4 sm:grid-cols-6 lg:grid-cols-8"
        >
          {ACHIEVEMENTS.map(([code, name, , rarity]) => (
            <div key={code} className="flex flex-col items-center gap-1 text-center">
              <AchievementBadge code={code} rarity={rarity} title={name} />
              <span className="text-xs leading-tight">{name}</span>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-end gap-6">
          <div data-testid="achievement-locked">
            <AchievementBadge
              code="lenin_peak"
              rarity="legendary"
              locked
              size="lg"
              name="Пик Ленина"
              title="одобренная заявка на пик Ленина (7134)"
            />
          </div>
          <div data-testid="achievement-unlocked">
            <AchievementBadge code="lenin_peak" rarity="legendary" size="lg" title="Пик Ленина" />
          </div>
          {ACHIEVEMENTS.slice(0, 6).map(([code, , condition, rarity]) => (
            <AchievementBadge
              key={code}
              code={code}
              rarity={rarity}
              locked
              size="sm"
              title={condition}
            />
          ))}
          <span data-testid="achievement-unknown">
            <AchievementBadge code="unknown_new" rarity="epic" size="sm" title="Новое достижение" />
          </span>
        </div>
      </section>
    </main>
  );
}
