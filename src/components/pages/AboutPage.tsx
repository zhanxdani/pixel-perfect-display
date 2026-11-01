import { Link } from "@tanstack/react-router";
import {
  Building2,
  Compass,
  Mail,
  MapPin,
  MessageSquareText,
  Mountain,
  Phone,
  Send,
} from "lucide-react";
import { AboutHero } from "@/components/about/AboutHero";
import { AboutNav, type AboutSection } from "@/components/about/AboutNav";
import { FounderCard } from "@/components/about/FounderCard";
import { InvestorBlock } from "@/components/about/InvestorBlock";
import { Roadmap } from "@/components/about/Roadmap";
import { TeamRow } from "@/components/about/TeamRow";
import { MissionAndValues } from "@/components/about/ValuesRow";
import { PartnersRow } from "@/components/partners/PartnersRow";
import { routeTo, useT, type SiteLang } from "@/i18n";
import { aboutPageOf, useAboutPage, type AboutPageData } from "@/lib/about";

const howIcons = [Mountain, Compass, Send, MessageSquareText];

/**
 * «О нас» (docs/about.md): /about, /en/about, /ky/about. The content comes
 * from the admin panel through the route's loader (`initial`); without it,
 * or before the tables exist, the dictionary texts, and the blocks only the
 * database fills (founder, team, roadmap, investors, stats) are hidden.
 */
export function AboutPage({ lang, initial }: { lang: SiteLang; initial: AboutPageData | null }) {
  const dict = useT();
  const t = dict.about;
  const data = useAboutPage(lang, initial).data ?? aboutPageOf(lang, null, [], [], null, null);
  const hasTeam = data.team.length > 0 || data.advisors.length > 0;
  const sections: AboutSection[] = [
    "story",
    ...(hasTeam ? (["team"] as const) : []),
    ...(data.roadmap.items.length > 0 ? (["roadmap"] as const) : []),
    ...(data.investor ? (["investors"] as const) : []),
    "contacts",
  ];
  const c = t.contacts;

  return (
    <>
      <AboutNav sections={sections} />
      <AboutHero data={data} />
      {data.founder ? <FounderCard founder={data.founder} /> : null}
      <MissionAndValues data={data} />
      <TeamRow data={data} />

      {/* «Как это работает» in the footer leads here (/about#how). */}
      <section id="how" className="scroll-mt-32 border-y border-border bg-card">
        <div className="container-page section-y">
          <h2 className="h2-display text-foreground">{t.howTitle}</h2>
          <ul className="mt-10 grid gap-8 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
            {t.how.map((h, i) => {
              const Icon = howIcons[i] ?? Compass;
              return (
                <li key={h.title}>
                  <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
                    <Icon className="h-6 w-6" />
                  </span>
                  <h3 className="mt-4 text-[18px] font-bold text-foreground">{h.title}</h3>
                  <p className="mt-2 text-[15px] text-muted-foreground">{h.text}</p>
                </li>
              );
            })}
          </ul>
          <div className="mt-12 flex flex-wrap gap-3">
            <Link
              to={routeTo(lang, "/tours")}
              className="inline-flex h-12 items-center rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
            >
              {t.toursCta}
            </Link>
            <Link
              to={routeTo(lang, "/for-organizers")}
              className="inline-flex h-12 items-center rounded-[12px] border border-border bg-background px-6 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
            >
              {t.organizersCta}
            </Link>
          </div>
        </div>
      </section>

      {data.roadmap.items.length > 0 ? <Roadmap data={data} /> : null}
      <PartnersRow />
      {data.investor ? <InvestorBlock investor={data.investor} founder={data.founder} /> : null}

      <section id="contacts" className="container-page section-y scroll-mt-32">
        <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-16">
          <div>
            <h2 className="h2-display text-foreground">{t.contactsTitle}</h2>
            <p className="mt-3 max-w-sm text-[16px] text-muted-foreground">{t.contactsText}</p>
          </div>
          <dl className="grid gap-4 sm:grid-cols-2">
            <ContactCard icon={Mail} label={t.emailLabel}>
              <a
                href={`mailto:${c.email}`}
                className="inline-flex min-h-10 items-center text-[18px] font-bold text-primary hover:underline"
              >
                {c.email}
              </a>
            </ContactCard>
            <ContactCard icon={Phone} label={t.phoneLabel}>
              <a
                href={`tel:${c.phone.replace(/\s/g, "")}`}
                className="inline-flex min-h-10 items-center text-[18px] font-bold text-primary hover:underline"
              >
                {c.phone}
              </a>
            </ContactCard>
            <ContactCard icon={MapPin} label={t.addressLabel}>
              <span className="text-[16px] font-bold text-foreground">{c.address}</span>
              <span className="mt-1 block text-[14px] text-muted-foreground">{t.city}</span>
            </ContactCard>
            <ContactCard icon={Building2} label={t.companyLabel}>
              <span className="text-[16px] font-bold text-foreground">{c.company}</span>
              <span className="mt-1 block text-[14px] text-muted-foreground">{c.inn}</span>
            </ContactCard>
          </dl>
        </div>
      </section>
    </>
  );
}

function ContactCard({
  icon: Icon,
  label,
  children,
}: {
  icon: typeof Mail;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="rounded-[16px] border border-border bg-card p-6 shadow-[var(--shadow-card)]">
      <dt className="flex items-center gap-2 text-[14px] font-semibold text-muted-foreground">
        <Icon className="h-4 w-4" />
        {label}
      </dt>
      <dd className="mt-2">{children}</dd>
    </div>
  );
}
