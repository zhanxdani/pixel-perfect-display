import { valueIcon } from "@/components/about/icons";
import { useT } from "@/i18n";
import type { AboutPageData } from "@/lib/about";

/**
 * The mission (texts from the admin, else the dictionary) and the values:
 * a scroll-snap row on phones, a grid from md.
 */
export function MissionAndValues({ data }: { data: AboutPageData }) {
  const t = useT().about;
  const values = data.values.length > 0 ? data.values : t.values;
  return (
    <section className="container-page section-y">
      <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-16">
        <h2 className="h2-display text-foreground">{data.mission.title ?? t.missionTitle}</h2>
        <p className="max-w-2xl text-[18px] leading-relaxed text-foreground">
          {data.mission.text ?? t.mission}
        </p>
      </div>
      {values.length > 0 ? (
        <>
          <h3 className="mt-12 text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
            {t.valuesTitle}
          </h3>
          <ul className="-mx-4 mt-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 [&::-webkit-scrollbar]:hidden">
            {values.map((v) => {
              const Icon = valueIcon(v.icon);
              return (
                <li
                  key={v.title}
                  className="w-[78%] shrink-0 snap-start rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] sm:w-[60%] md:w-auto"
                >
                  <span className="flex h-11 w-11 items-center justify-center rounded-[12px] bg-secondary text-primary">
                    <Icon className="h-5 w-5" />
                  </span>
                  <p className="mt-4 text-[18px] font-bold text-foreground">{v.title}</p>
                  {v.text ? (
                    <p className="mt-2 text-[15px] text-muted-foreground">{v.text}</p>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
    </section>
  );
}
