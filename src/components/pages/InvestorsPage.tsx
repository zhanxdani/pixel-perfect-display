import { Link } from "@tanstack/react-router";
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  Check,
  ClipboardList,
  Languages,
  LayoutDashboard,
  Mail,
  Phone,
  Send,
  Smartphone,
  Star,
  type LucideIcon,
} from "lucide-react";
import { Eyebrow } from "@/components/about/Eyebrow";
import { InvestorBlock } from "@/components/about/InvestorBlock";
import { pluralWord, routeTo, UNITS, useT, type SiteLang } from "@/i18n";
import {
  aboutPageOf,
  monthLabel,
  periodLabel,
  useAboutPage,
  type AboutPageData,
} from "@/lib/about";
import { cn } from "@/lib/utils";

/** Where the page writes to until the admin sets investor_email in /admin/about. */
const INVESTOR_CONTACT_EMAIL = "connect@tourricon.com";

const worksIcons: LucideIcon[] = [BadgeCheck, Send, Star, Languages, LayoutDashboard, Smartphone];

/**
 * «Инвесторам» (docs/investors.md): /investors, /en/investors, /ky/investors —
 * the page the investor business card's QR code opens (/i). One screen of
 * what the project is, what already works, how it earns and where it goes.
 * The texts are the dictionary's; the live numbers, the roadmap and the
 * metrics, deck and email of the investor block come from the same data as
 * «О нас» (/admin/about), so nothing here needs its own table.
 */
export function InvestorsPage({
  lang,
  initial,
}: {
  lang: SiteLang;
  initial: AboutPageData | null;
}) {
  const dict = useT();
  const t = dict.investorsPage;
  const data = useAboutPage(lang, initial).data ?? aboutPageOf(lang, null, [], [], null, null);
  const email = data.investor?.email ?? INVESTOR_CONTACT_EMAIL;
  const c = dict.about.contacts;
  const mailto = `mailto:${email}?subject=${encodeURIComponent(t.askSubject)}`;
  const roadmap = data.roadmap.items.filter((i) => i.status !== "changed").slice(0, 4);

  return (
    <>
      <section className="container-page pt-10 md:pt-16">
        <Eyebrow>{t.eyebrow}</Eyebrow>
        <h1 className="h1-display mt-3 max-w-4xl text-foreground">{t.title}</h1>
        <p className="mt-5 max-w-2xl text-[17px] leading-relaxed text-muted-foreground md:text-[19px]">
          {t.lead}
        </p>
        <ul className="mt-6 flex flex-wrap gap-2">
          {t.facts.map((f) => (
            <li
              key={f}
              className="rounded-full border border-border bg-card px-3 py-1.5 text-[13px] font-semibold text-foreground"
            >
              {f}
            </li>
          ))}
        </ul>
        <div className="mt-8 flex flex-wrap items-center gap-3">
          <a
            href={mailto}
            className="inline-flex h-12 items-center gap-2 rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
          >
            <Mail className="h-4 w-4" />
            {t.ctaDeck}
          </a>
          <Link
            to={routeTo(lang, "/tours")}
            className="inline-flex h-12 items-center gap-2 rounded-[12px] border border-border bg-background px-6 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
          >
            {t.ctaSite}
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
        {data.stats ? (
          <dl aria-label={t.statsLabel} className="mt-10 grid grid-cols-3 gap-2 md:gap-4">
            {[
              { n: data.stats.tours, label: pluralWord(lang, data.stats.tours, UNITS.tour) },
              {
                n: data.stats.organizers,
                label: pluralWord(lang, data.stats.organizers, UNITS.organizer),
              },
              { n: data.stats.regions, label: pluralWord(lang, data.stats.regions, UNITS.region) },
            ].map((it) => (
              <div
                key={it.label}
                className="rounded-[16px] border border-border bg-card px-2 py-4 text-center shadow-[var(--shadow-card)] md:py-5"
              >
                <dd className="text-[26px] font-bold leading-none tabular-nums text-primary md:text-[34px]">
                  {it.n}
                </dd>
                <dt className="mt-1.5 text-[12px] font-medium text-muted-foreground md:text-[14px]">
                  {it.label}
                </dt>
              </div>
            ))}
          </dl>
        ) : null}
      </section>

      <section className="container-page section-y">
        <div className="grid gap-5 md:grid-cols-2">
          <PointList title={t.problemTitle} items={t.problem} />
          <PointList title={t.solutionTitle} items={t.solution} accent />
        </div>
      </section>

      <section className="border-y border-border bg-card">
        <div className="container-page section-y">
          <h2 className="h2-display text-foreground">{t.worksTitle}</h2>
          <p className="mt-3 max-w-2xl text-[16px] text-muted-foreground">{t.worksLead}</p>
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {t.works.map((w, i) => {
              const Icon = worksIcons[i] ?? ClipboardList;
              return (
                <li
                  key={w.title}
                  className="rounded-[16px] border border-border bg-background p-6 shadow-[var(--shadow-card)]"
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
                    <Icon className="h-6 w-6" />
                  </span>
                  <h3 className="mt-5 text-[18px] font-bold leading-snug text-foreground">
                    {w.title}
                  </h3>
                  <p className="mt-2 text-[15px] text-muted-foreground">{w.text}</p>
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      <section className="container-page section-y">
        <h2 className="h2-display text-foreground">{t.modelTitle}</h2>
        <p className="mt-3 max-w-2xl text-[16px] text-muted-foreground">{t.modelLead}</p>
        <ol className="mt-10 grid gap-8 md:grid-cols-3 md:gap-6">
          {t.model.map((m, i) => (
            <li key={m.title}>
              <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary text-[17px] font-bold text-primary-foreground">
                {i + 1}
              </span>
              <h3 className="mt-4 text-[20px] font-bold text-foreground">{m.title}</h3>
              <p className="mt-2 max-w-sm text-[15px] text-muted-foreground">{m.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {roadmap.length > 0 ? (
        <section className="border-y border-border bg-card">
          <div className="container-page section-y">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <h2 className="h2-display text-foreground">{t.roadmapTitle}</h2>
                <p className="mt-3 max-w-2xl text-[16px] text-muted-foreground">{t.roadmapLead}</p>
              </div>
              <Link
                to={routeTo(lang, "/about")}
                hash="roadmap"
                className="inline-flex h-11 items-center gap-2 rounded-[12px] border border-border bg-background px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
              >
                {t.roadmapAll}
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
            <ul className="mt-8 grid gap-3 md:grid-cols-2">
              {roadmap.map((item) => {
                const done = item.status === "done";
                const date =
                  done && item.completedOn
                    ? monthLabel(lang, item.completedOn)
                    : item.targetDate && item.targetPrecision
                      ? periodLabel(lang, item.targetDate, item.targetPrecision)
                      : null;
                return (
                  <li
                    key={item.id}
                    className="flex gap-3 rounded-[16px] border border-border bg-background p-4"
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border-2",
                        done
                          ? "border-primary bg-primary text-primary-foreground"
                          : "border-primary bg-card text-primary",
                      )}
                    >
                      {done ? (
                        <Check className="h-3.5 w-3.5" />
                      ) : (
                        <span className="h-2 w-2 rounded-full bg-primary" />
                      )}
                    </span>
                    <div className="min-w-0">
                      <p className="text-[12px] font-bold uppercase tracking-wide text-muted-foreground">
                        {[date, dict.about.roadmap.status[item.status]].filter(Boolean).join(" · ")}
                      </p>
                      <h3 className="mt-1 text-[16px] font-bold leading-snug text-foreground">
                        {item.title}
                      </h3>
                    </div>
                  </li>
                );
              })}
            </ul>
          </div>
        </section>
      ) : null}

      {data.investor ? (
        <InvestorBlock investor={data.investor} founder={data.founder} />
      ) : (
        <section className="container-page section-y">
          <div className="flex flex-col items-start gap-6 rounded-[24px] bg-foreground p-6 text-background md:flex-row md:items-center md:justify-between md:p-10">
            <div>
              <h2 className="h2-display text-background">{t.askTitle}</h2>
              <p className="mt-3 max-w-2xl text-[16px] leading-relaxed text-background/80">
                {t.askText}
              </p>
            </div>
            <a
              href={mailto}
              className="inline-flex h-12 shrink-0 items-center gap-2 rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
            >
              <Mail className="h-4 w-4" />
              {t.ctaDeck}
            </a>
          </div>
        </section>
      )}

      <section id="contacts" className="container-page scroll-mt-32 pb-16 md:pb-24">
        <h2 className="h2-display text-foreground">{t.contactsTitle}</h2>
        <dl className="mt-8 grid gap-3 sm:grid-cols-3">
          <ContactCard icon={Mail} label={t.emailLabel}>
            <a href={`mailto:${email}`} className="font-bold text-foreground hover:text-primary">
              {email}
            </a>
          </ContactCard>
          <ContactCard icon={Phone} label={t.phoneLabel}>
            <a
              href={`tel:${c.phone.replace(/\s/g, "")}`}
              className="font-bold text-foreground hover:text-primary"
            >
              {c.phone}
            </a>
          </ContactCard>
          <ContactCard icon={Building2} label={t.companyLabel}>
            <span className="font-bold text-foreground">{c.company}</span>
            <span className="mt-0.5 block text-[13px] font-normal text-muted-foreground">
              {c.inn}
            </span>
          </ContactCard>
        </dl>
      </section>
    </>
  );
}

function PointList({
  title,
  items,
  accent = false,
}: {
  title: string;
  items: readonly string[];
  accent?: boolean;
}) {
  return (
    <div
      className={cn(
        "rounded-[20px] p-6 md:p-8",
        accent ? "bg-primary text-primary-foreground" : "border border-border bg-card",
      )}
    >
      <h2 className={cn("text-[22px] font-bold", accent ? "" : "text-foreground")}>{title}</h2>
      <ul className="mt-5 space-y-4">
        {items.map((p) => (
          <li key={p} className="flex gap-3">
            <span
              className={cn(
                "mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full",
                accent ? "bg-primary-foreground/20" : "bg-secondary text-primary",
              )}
            >
              {accent ? (
                <Check className="h-3.5 w-3.5" />
              ) : (
                <span className="h-2 w-2 rounded-full bg-primary" />
              )}
            </span>
            <p
              className={cn(
                "text-[15px] leading-relaxed",
                accent ? "text-primary-foreground/90" : "text-muted-foreground",
              )}
            >
              {p}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}

function ContactCard({
  icon: Icon,
  label,
  children,
}: {
  icon: LucideIcon;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="flex items-center gap-4 rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)]">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] bg-secondary text-primary">
        <Icon className="h-5 w-5" />
      </span>
      <div className="min-w-0">
        <dt className="text-[13px] text-muted-foreground">{label}</dt>
        <dd className="mt-0.5 text-[15px] leading-snug">{children}</dd>
      </div>
    </div>
  );
}
