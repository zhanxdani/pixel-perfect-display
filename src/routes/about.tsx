import { createFileRoute, Link } from "@tanstack/react-router";
import { Compass, Mail, MapPin, MessageSquareText, Mountain, Send } from "lucide-react";
import heroImage from "@/assets/hero-kyrgyzstan.jpg";
import ru from "@/i18n/ru";

export const Route = createFileRoute("/about")({
  head: () => ({
    meta: [
      { title: "О Tourricon" },
      { name: "description", content: ru.about.lead },
      { property: "og:title", content: "О Tourricon" },
      { property: "og:description", content: ru.about.lead },
    ],
  }),
  component: AboutPage,
});

const t = ru.about;
const howIcons = [Mountain, Compass, Send, MessageSquareText];

function AboutPage() {
  return (
    <>
      <section className="container-page pt-10 md:pt-16">
        <h1 className="h1-display max-w-3xl text-foreground">{t.title}</h1>
        <p className="mt-5 max-w-2xl text-[18px] text-muted-foreground">{t.lead}</p>
        <div className="mt-10 aspect-[21/9] overflow-hidden rounded-[20px] bg-muted">
          <img
            src={heroImage}
            alt={ru.notFound.imageAlt}
            width={1920}
            height={1200}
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

      <section className="border-y border-border bg-card">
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
              to="/tours"
              className="inline-flex h-12 items-center rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
            >
              {t.toursCta}
            </Link>
            <Link
              to="/for-organizers"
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
                  className="text-[18px] font-bold text-primary hover:underline"
                >
                  {t.email}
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
          </dl>
        </div>
      </section>
    </>
  );
}
