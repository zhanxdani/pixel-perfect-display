import { useQuery } from "@tanstack/react-query";
import { RamMark } from "@/components/RamMark";
import { isSiteLang, type SiteLang, useDictionary } from "@/i18n";
import { rarityColorVar, type AchievementRarity } from "@/lib/leagues";
import { fetchXpCatalog } from "@/lib/xp";
import { AchievementBadge } from "./AchievementBadge";

/**
 * The link preview of an achievement page, 1200×630 (docs/xp.md, «Превью
 * ссылки»): drawn in `vite dev` at /dev/og?code=…&lang=… and photographed by
 * scripts/og-achievements.mjs into public/og/achievements/<lang>/<code>.jpg.
 * No nick: one picture per achievement and language serves every person.
 * `_default` — the generic medal, for an achievement added after the pictures.
 */
export function AchievementOgCard({ code, lang: raw }: { code: string; lang: string }) {
  const lang: SiteLang = isSiteLang(raw) ? raw : "ru";
  const d = useDictionary(lang);
  const catalog = useQuery({ queryKey: ["xp", "catalog", "og"], queryFn: fetchXpCatalog });
  if (catalog.isPending) return null;
  const a = catalog.data?.achievements.find((x) => x.code === code);
  if (code !== "_default" && !a) {
    return <p data-testid="og-missing">{code}: not in get_xp_catalog()</p>;
  }
  const rarity: AchievementRarity = a?.rarity ?? "common";
  const name = a ? a.names[lang] || a.names.ru : d.xpSocial.og.default;
  const text = a ? a.descriptions[lang] || a.descriptions.ru : "";
  const color = rarityColorVar(rarity);
  return (
    <div
      id="og"
      data-ready="true"
      className="fixed left-0 top-0 z-[2147483647] flex overflow-hidden bg-background font-sans"
      style={{
        width: 1200,
        height: 630,
        backgroundImage: `radial-gradient(circle at 24% 50%, color-mix(in oklch, ${color} 22%, transparent) 0, transparent 46%), linear-gradient(135deg, var(--background), color-mix(in oklch, var(--primary) 8%, var(--background)))`,
      }}
    >
      <div className="flex w-[480px] shrink-0 items-center justify-center">
        <AchievementBadge
          code={a ? code : "_default"}
          rarity={rarity}
          title={name}
          size="lg"
          className="scale-[3.2]"
        />
      </div>
      <div className="flex min-w-0 flex-1 flex-col pb-14 pr-20 pt-24">
        {a ? (
          <span className="text-[30px] font-bold uppercase tracking-wide" style={{ color }}>
            {d.xp.rarity[rarity]}
            {a.bonus ? ` · +${a.bonus} XP` : ""}
          </span>
        ) : null}
        <h1 className="mt-4 text-[76px] font-extrabold leading-[1.02] tracking-tight text-foreground">
          {name}
        </h1>
        {text ? (
          <p className="mt-6 text-[34px] font-medium leading-snug text-muted-foreground">{text}</p>
        ) : null}
        <div className="mt-auto flex flex-col gap-2 pt-8">
          <span className="inline-flex items-baseline text-[44px] font-extrabold tracking-tight text-foreground">
            Tou
            <RamMark className="mx-[0.02em] h-[0.74em] w-[1.25em] text-primary" />
            icon
          </span>
          <span className="text-[24px] font-semibold text-muted-foreground">
            {d.xpSocial.og.tagline}
          </span>
        </div>
      </div>
    </div>
  );
}
