import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, BadgePercent, Inbox, Smartphone, Star } from "lucide-react";
import heroImage from "@/assets/organizers-hero.jpg";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import ru from "@/i18n/ru";
import { cn } from "@/lib/utils";
import { useAuth } from "@/lib/auth";
import { seo } from "@/lib/seo";

export const Route = createFileRoute("/for-organizers")({
  head: () => ({
    meta: seo({
      title: "Организаторам — Tourricon",
      description: `${ru.forOrganizers.title}. ${ru.forOrganizers.subtitle}.`,
      path: "/for-organizers",
    }),
  }),
  component: ForOrganizersPage,
});

const t = ru.forOrganizers;
const benefitIcons = [Inbox, Star, Smartphone, BadgePercent];

function Cta({ inverted = false, className }: { inverted?: boolean; className?: string }) {
  const { user, profile } = useAuth();
  const isOrganizer = !!profile?.organizer_id;
  const linkProps = !user
    ? ({ to: "/register", search: { role: "organizer" } } as const)
    : isOrganizer
      ? ({ to: "/organizer" } as const)
      : ({ to: "/organizer/onboarding" } as const);
  return (
    <Link
      {...linkProps}
      className={cn(
        "inline-flex h-12 items-center justify-center gap-2 rounded-[12px] px-6 text-[15px] font-semibold transition-colors duration-150",
        inverted
          ? "bg-card text-primary hover:bg-card/90"
          : "bg-primary text-primary-foreground hover:bg-primary/90",
        className,
      )}
    >
      {isOrganizer ? t.ctaCabinet : t.cta}
      <ArrowRight className="h-4 w-4" />
    </Link>
  );
}

function ForOrganizersPage() {
  return (
    <>
      <section className="relative isolate">
        <img
          src={heroImage}
          alt={t.heroAlt}
          width={1920}
          height={1280}
          fetchPriority="high"
          decoding="async"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-foreground/75 via-foreground/40 to-foreground/20" />
        <div className="container-page relative flex min-h-[520px] flex-col justify-end pb-14 pt-28 md:min-h-[620px] md:pb-20">
          <h1 className="h1-display max-w-3xl text-card">{t.title}</h1>
          <p className="mt-5 max-w-xl text-[18px] text-card/90">{t.subtitle}</p>
          <div className="mt-9 flex flex-wrap items-center gap-4">
            <Cta inverted />
            <span className="text-[14px] text-card/80">{t.ctaHint}</span>
          </div>
        </div>
      </section>

      <section className="container-page section-y">
        <h2 className="h2-display text-foreground">{t.benefitsTitle}</h2>
        <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {t.benefits.map((b, i) => {
            const Icon = benefitIcons[i] ?? Star;
            return (
              <li
                key={b.title}
                className="rounded-[16px] border border-border bg-card p-6 shadow-[var(--shadow-card)]"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-[12px] bg-secondary text-primary">
                  <Icon className="h-6 w-6" />
                </span>
                <h3 className="mt-5 text-[18px] font-bold leading-snug text-foreground">
                  {b.title}
                </h3>
                <p className="mt-2 text-[15px] text-muted-foreground">{b.text}</p>
              </li>
            );
          })}
        </ul>
      </section>

      <section className="border-y border-border bg-card">
        <div className="container-page section-y">
          <h2 className="h2-display text-foreground">{t.stepsTitle}</h2>
          <ol className="mt-10 grid gap-8 md:grid-cols-3 md:gap-6">
            {t.steps.map((s, i) => (
              <li key={s.title} className="relative">
                <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary text-[17px] font-bold text-primary-foreground">
                  {i + 1}
                </span>
                <h3 className="mt-4 text-[20px] font-bold text-foreground">{s.title}</h3>
                <p className="mt-2 max-w-sm text-[15px] text-muted-foreground">{s.text}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="container-page section-y">
        <div className="grid gap-8 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-16">
          <h2 className="h2-display text-foreground">{t.faqTitle}</h2>
          <Accordion type="single" collapsible className="w-full">
            {t.faq.map((f, i) => (
              <AccordionItem key={f.q} value={`q${i}`} className="border-border">
                <AccordionTrigger className="py-5 text-left text-[17px] font-semibold text-foreground hover:no-underline">
                  {f.q}
                </AccordionTrigger>
                <AccordionContent className="pb-5 text-[15px] leading-relaxed text-muted-foreground">
                  {f.a}
                </AccordionContent>
              </AccordionItem>
            ))}
          </Accordion>
        </div>
      </section>

      <section className="container-page pb-16 md:pb-24">
        <div className="flex flex-col items-start gap-6 rounded-[20px] bg-primary px-6 py-10 md:flex-row md:items-center md:justify-between md:px-12 md:py-14">
          <div>
            <h2 className="h2-display text-primary-foreground">{t.finalTitle}</h2>
            <p className="mt-3 text-[17px] text-primary-foreground/85">{t.finalText}</p>
          </div>
          <Cta inverted className="shrink-0" />
        </div>
      </section>
    </>
  );
}
