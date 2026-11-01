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
import { MountainsImage } from "@/components/MountainsImage";
import { routeTo, useLang, useT } from "@/i18n";

const howIcons = [Mountain, Compass, Send, MessageSquareText];

/** «О проекте» / About: /about and /en/about. */
export function AboutPage() {
  const lang = useLang();
  const dict = useT();
  const t = dict.about;
  return (
    <>
      <section className="container-page pt-10 md:pt-16">
        <h1 className="h1-display max-w-3xl text-foreground">{t.title}</h1>
        <p className="mt-5 max-w-2xl text-[18px] text-muted-foreground">{t.lead}</p>
        <div className="mt-10 aspect-[21/9] overflow-hidden rounded-[20px] bg-muted">
          <MountainsImage
            alt={dict.notFound.imageAlt}
            priority
            sizes="(min-width: 1200px) 1160px, 100vw"
            className="h-full w-full object-cover"
          />
        </div>
      </section>

      <section className="container-page section-y">
        <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-16">
          <h2 className="h2-display text-foreground">{t.missionTitle}</h2>
          <p className="max-w-2xl text-[18px] leading-relaxed text-foreground">{t.mission}</p>
        </div>
      </section>

      {/* «Как это работает» in the footer leads here (/about#how). */}
      <section id="how" className="scroll-mt-24 border-y border-border bg-card">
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
              className="inline-flex h-12 items-center rounded-[12px] border border-border bg-card px-6 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
            >
              {t.organizersCta}
            </Link>
          </div>
        </div>
      </section>

      <section id="contacts" className="container-page section-y scroll-mt-24">
        <div className="grid gap-6 lg:grid-cols-[320px_minmax(0,1fr)] lg:gap-16">
          <div>
            <h2 className="h2-display text-foreground">{t.contactsTitle}</h2>
            <p className="mt-3 max-w-sm text-[16px] text-muted-foreground">{t.contactsText}</p>
          </div>
          <dl className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-[16px] border border-border bg-card p-6 shadow-[var(--shadow-card)]">
              <dt className="flex items-center gap-2 text-[14px] font-semibold text-muted-foreground">
                <Mail className="h-4 w-4" />
                {t.emailLabel}
              </dt>
              <dd className="mt-2">
                <a
                  href={`mailto:${t.email}`}
                  className="inline-flex min-h-10 items-center text-[18px] font-bold text-primary hover:underline"
                >
                  {t.email}
                </a>
              </dd>
            </div>
            <div className="rounded-[16px] border border-border bg-card p-6 shadow-[var(--shadow-card)]">
              <dt className="flex items-center gap-2 text-[14px] font-semibold text-muted-foreground">
                <Phone className="h-4 w-4" />
                {t.phoneLabel}
              </dt>
              <dd className="mt-2">
                <a
                  href={`tel:${t.phone.replace(/\s+/g, "")}`}
                  className="inline-flex min-h-10 items-center text-[18px] font-bold text-primary hover:underline"
                >
                  {t.phone}
                </a>
              </dd>
            </div>
            <div className="rounded-[16px] border border-border bg-card p-6 shadow-[var(--shadow-card)]">
              <dt className="flex items-center gap-2 text-[14px] font-semibold text-muted-foreground">
                <MapPin className="h-4 w-4" />
                {t.cityLabel}
              </dt>
              <dd className="mt-2 text-[18px] font-bold text-foreground">{t.city}</dd>
            </div>
            <div className="rounded-[16px] border border-border bg-card p-6 shadow-[var(--shadow-card)]">
              <dt className="flex items-center gap-2 text-[14px] font-semibold text-muted-foreground">
                <Building2 className="h-4 w-4" />
                {t.companyLabel}
              </dt>
              <dd className="mt-2 text-[16px] font-bold text-foreground">{t.company}</dd>
            </div>
          </dl>
        </div>
      </section>
    </>
  );
}
