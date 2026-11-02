import { Eyebrow } from "@/components/about/Eyebrow";
import { valueIcon } from "@/components/about/icons";
import { useT } from "@/i18n";
import type { AboutPageData } from "@/lib/about";

/**
 * The mission (texts from the admin, else the dictionary) and the values
 * as tinted cards: a scroll-snap row on phones, a grid from md.
 */
export function MissionAndValues({ data }: { data: AboutPageData }) {
  const t = useT().about;
  const values = data.values.length > 0 ? data.values : t.values;
  return (
    <section className="container-page section-y">
      <Eyebrow>{t.missionEyebrow}</Eyebrow>
      <div className="mt-2 grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)] lg:gap-16">
        <h2 className="h2-display text-foreground">{data.mission.title ?? t.missionTitle}</h2>
        <p className="max-w-2xl text-[17px] leading-relaxed text-foreground">
          {data.mission.text ?? t.mission}
        </p>
      </div>
      {values.length > 0 ? (
        <div className="mt-12">
          <Eyebrow>{t.valuesEyebrow}</Eyebrow>
          <h2 className="h2-display mt-2 text-foreground">{t.valuesTitle}</h2>
          <ul className="-mx-4 mt-6 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden">
            {values.map((v) => {
              const Icon = valueIcon(v.icon);
              return (
                <li
                  key={v.title}
                  className="w-[72%] shrink-0 snap-start rounded-[20px] bg-secondary p-5 sm:w-[56%] md:w-auto"
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-[14px] bg-card text-primary shadow-[var(--shadow-card)]">
                    <Icon className="h-6 w-6" />
                  </span>
                  <p className="mt-5 text-[19px] font-bold text-foreground">{v.title}</p>
                  {v.text ? (
                    <p className="mt-2 text-[15px] leading-relaxed text-muted-foreground">
                      {v.text}
                    </p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
