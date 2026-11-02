import { Globe, Instagram, Linkedin, Send, UserRound } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Eyebrow } from "@/components/about/Eyebrow";
import { useT } from "@/i18n";
import type { AboutMember, AboutPageData } from "@/lib/about";
import { cn } from "@/lib/utils";

const fill = (template: string, values: Record<string, string | number>) =>
  template.replace(/\{(\w+)\}/g, (_, k: string) => String(values[k] ?? ""));

/** Icon links to a member's profiles, each named for screen readers. */
export function MemberLinks({ member: m, className }: { member: AboutMember; className?: string }) {
  const t = useT().about.team.link;
  const links = [
    { href: m.linkedin, label: t.linkedin, Icon: Linkedin },
    { href: m.telegram, label: t.telegram, Icon: Send },
    { href: m.instagram, label: t.instagram, Icon: Instagram },
    { href: m.website, label: t.website, Icon: Globe },
  ].filter((l): l is typeof l & { href: string } => !!l.href);
  if (links.length === 0) return null;
  return (
    <ul className={cn("flex gap-1", className)}>
      {links.map(({ href, label, Icon }) => (
        <li key={href}>
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={fill(label, { name: m.name })}
            className="flex h-11 w-11 items-center justify-center rounded-full text-muted-foreground transition-colors duration-150 hover:bg-secondary hover:text-primary"
          >
            <Icon className="h-5 w-5" />
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * «Команда»: the team as scroll-snap cards (a square photo, the name, the
 * role, a fun fact, the links), dots under them on phones, the «Хотите к
 * нам?» card at the end when hiring is on, the advisors as a compact list.
 * Nothing without members.
 */
export function TeamRow({ data }: { data: AboutPageData }) {
  const t = useT().about.team;
  const { team, advisors, hiring } = data;
  const row = useRef<HTMLUListElement>(null);
  const [active, setActive] = useState(0);
  const cards = team.length + (hiring ? 1 : 0);

  useEffect(() => {
    const el = row.current;
    if (!el) return;
    const onScroll = () => {
      const first = el.firstElementChild as HTMLElement | null;
      const step = first ? first.offsetWidth + 12 : 1;
      setActive(Math.min(cards - 1, Math.max(0, Math.round(el.scrollLeft / step))));
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [cards]);

  if (team.length === 0 && advisors.length === 0) return null;

  return (
    <section id="team" className="scroll-mt-32 border-y border-border bg-card">
      <div className="container-page section-y">
        <Eyebrow>{t.eyebrow}</Eyebrow>
        <h2 className="h2-display mt-2 text-foreground">{t.title}</h2>
        <p className="mt-2 max-w-xl text-[16px] text-muted-foreground">{t.lead}</p>

        {team.length > 0 ? (
          <>
            <ul
              ref={row}
              className="-mx-4 mt-8 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 [scrollbar-width:none] md:mx-0 md:grid md:grid-cols-3 md:overflow-visible md:px-0 lg:grid-cols-4 [&::-webkit-scrollbar]:hidden"
            >
              {team.map((m) => (
                <li
                  key={m.id}
                  className="w-[72%] shrink-0 snap-center overflow-hidden rounded-[20px] border border-border bg-background shadow-[var(--shadow-card)] sm:w-[48%] md:w-auto"
                >
                  <div className="aspect-square overflow-hidden bg-secondary">
                    {m.photo ? (
                      <img
                        src={m.photo}
                        alt={m.name}
                        width={400}
                        height={400}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <span className="flex h-full w-full items-center justify-center text-muted-foreground">
                        <UserRound className="h-12 w-12" />
                      </span>
                    )}
                  </div>
                  <p className="mt-4 text-[18px] font-bold leading-tight text-foreground">
                    {m.name}
                  </p>
                  {m.role ? <p className="mt-1 text-[14px] text-primary">{m.role}</p> : null}
                  {m.bio ? <p className="mt-2 text-[14px] text-muted-foreground">{m.bio}</p> : null}
                  {m.funFact ? (
                    <p className="mt-2 text-[14px] italic text-foreground">{m.funFact}</p>
                  ) : null}
                  <MemberLinks member={m} className="mt-3 -ml-2" />
                </li>
              ))}
              {hiring ? (
                <li className="flex w-[72%] shrink-0 snap-center flex-col justify-center rounded-[20px] border-2 border-dashed border-primary/40 bg-secondary/40 p-5 sm:w-[48%] md:w-auto">
                  <p className="text-[20px] font-bold text-foreground">{t.hiringTitle}</p>
                  <p className="mt-2 text-[15px] text-muted-foreground">
                    {hiring.text ?? t.hiringText}
                  </p>
                  {hiring.url ? (
                    <a
                      href={hiring.url}
                      {...(hiring.url.startsWith("http")
                        ? { target: "_blank", rel: "noopener noreferrer" }
                        : {})}
                      className="mt-4 inline-flex h-11 items-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
                    >
                      {t.hiringCta}
                    </a>
                  ) : null}
                </li>
              ) : null}
            </ul>
            {cards > 1 ? (
              <ol className="mt-3 flex justify-center gap-1.5 md:hidden" aria-hidden>
                {Array.from({ length: cards }, (_, i) => (
                  <li
                    key={i}
                    className={cn(
                      "h-1.5 rounded-full transition-all duration-200",
                      i === active ? "w-5 bg-primary" : "w-1.5 bg-border",
                    )}
                  />
                ))}
              </ol>
            ) : null}
            <p className="sr-only" aria-live="polite">
              {fill(t.card, { n: active + 1, total: cards })}
            </p>
          </>
        ) : null}

        {advisors.length > 0 ? (
          <div className="mt-10">
            <h3 className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
              {t.advisorsTitle}
            </h3>
            <ul className="mt-3 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {advisors.map((m) => (
                <li
                  key={m.id}
                  className="flex items-center gap-3 rounded-[14px] border border-border bg-background p-3"
                >
                  {m.photo ? (
                    <img
                      src={m.photo}
                      alt={m.name}
                      width={56}
                      height={56}
                      loading="lazy"
                      decoding="async"
                      className="h-14 w-14 shrink-0 rounded-full object-cover"
                    />
                  ) : (
                    <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-muted text-muted-foreground">
                      <UserRound className="h-6 w-6" />
                    </span>
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-[15px] font-bold text-foreground">{m.name}</p>
                    {m.role ? (
                      <p className="truncate text-[13px] text-muted-foreground">{m.role}</p>
                    ) : null}
                  </div>
                  <MemberLinks member={m} />
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </section>
  );
}
