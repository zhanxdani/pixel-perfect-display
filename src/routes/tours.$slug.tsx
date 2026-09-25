import { createFileRoute, Link } from "@tanstack/react-router";
import { Backpack, Check, ImageOff, MapPin, X } from "lucide-react";
import { useState } from "react";
import { BookingCard } from "@/components/booking/BookingCard";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { TourReviews } from "@/components/reviews/TourReviews";
import ru from "@/i18n/ru";
import { usePublicTour, type PublicTour } from "@/lib/booking";
import { formatDuration } from "@/lib/tours";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/tours/$slug")({
  head: () => ({
    meta: [
      { title: "Тур — Tourricon" },
      { name: "description", content: ru.pages.tourDetail.description },
      { property: "og:title", content: "Тур — Tourricon" },
      { property: "og:description", content: ru.pages.tourDetail.description },
    ],
  }),
  component: TourDetail,
});

function TourDetail() {
  const { slug } = Route.useParams();
  const tour = usePublicTour(slug);

  if (tour.isPending) {
    return (
      <div className="container-page section-y">
        <LoadingBlock />
      </div>
    );
  }
  if (tour.isError) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void tour.refetch()} />
      </div>
    );
  }
  if (!tour.data) {
    return (
      <div className="container-page section-y">
        <h1 className="h2-display text-foreground">{ru.pages.tourDetail.notFound}</h1>
        <p className="mt-4 text-[17px] text-muted-foreground">{ru.pages.tourDetail.notFoundText}</p>
        <Link
          to="/tours"
          className="mt-8 inline-flex h-12 items-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {ru.home.cta}
        </Link>
      </div>
    );
  }

  const t = tour.data;
  return <TourView tour={t} />;
}

const tp = ru.tourPage;

function TourView({ tour: t }: { tour: PublicTour }) {
  const [active, setActive] = useState(0);
  const photo = t.photos[active] ?? t.cover_url;
  const facts: { label: string; value: string }[] = [];
  if (t.duration_hours)
    facts.push({ label: tp.facts.duration, value: formatDuration(t.duration_hours) });
  if (t.max_participants)
    facts.push({
      label: tp.facts.group,
      value: t.min_participants
        ? tp.facts.groupRange
            .replace("{min}", String(t.min_participants))
            .replace("{max}", String(t.max_participants))
        : tp.facts.groupMax.replace("{max}", String(t.max_participants)),
    });
  facts.push({
    label: tp.facts.format,
    value: t.format === "individual" ? ru.catalog.individual : ru.catalog.group,
  });
  facts.push({
    label: tp.facts.difficulty,
    value: tp.difficulty[t.difficulty as keyof typeof tp.difficulty] ?? t.difficulty,
  });
  if (t.min_age)
    facts.push({
      label: tp.facts.age,
      value: tp.facts.ageFrom.replace("{age}", String(t.min_age)),
    });
  if (t.start_point) facts.push({ label: tp.facts.start, value: t.start_point });
  if (t.end_point) facts.push({ label: tp.facts.end, value: t.end_point });

  return (
    <div className="container-page py-8 md:py-12">
      {t.status !== "published" ? (
        <p className="mb-6 rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[15px] text-foreground">
          {tp.preview}
        </p>
      ) : null}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12">
        <div className="min-w-0">
          <div className="aspect-[16/9] overflow-hidden rounded-[20px] bg-muted">
            {photo ? (
              <img src={photo} alt={t.title} className="h-full w-full object-cover" />
            ) : (
              <div className="flex h-full items-center justify-center text-muted-foreground">
                <ImageOff className="h-8 w-8" />
              </div>
            )}
          </div>
          {t.photos.length > 1 ? (
            <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
              {t.photos.map((url, i) => (
                <button
                  key={url}
                  type="button"
                  onClick={() => setActive(i)}
                  aria-label={`${i + 1}`}
                  aria-current={i === active}
                  className={cn(
                    "h-16 w-24 shrink-0 overflow-hidden rounded-[10px] border-2 transition-colors duration-150",
                    i === active
                      ? "border-primary"
                      : "border-transparent opacity-80 hover:opacity-100",
                  )}
                >
                  <img src={url} alt="" loading="lazy" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          ) : null}

          {t.locations.length > 0 ? (
            <p className="mt-8 flex items-center gap-1.5 text-[15px] text-muted-foreground">
              <MapPin className="h-4 w-4 shrink-0" />
              {t.locations.join(", ")}
            </p>
          ) : null}
          <h1
            className={cn("h1-display text-foreground", t.locations.length > 0 ? "mt-2" : "mt-8")}
          >
            {t.title}
          </h1>
          {t.organizer ? (
            <Link
              to="/organizers/$slug"
              params={{ slug: t.organizer.slug }}
              className="mt-3 inline-block text-[15px] font-semibold text-primary hover:underline"
            >
              {t.organizer.display_name}
            </Link>
          ) : null}

          <dl className="mt-6 grid grid-cols-2 gap-4 rounded-[16px] border border-border bg-card p-5 sm:grid-cols-3">
            {facts.map((f) => (
              <div key={f.label}>
                <dt className="text-[13px] text-muted-foreground">{f.label}</dt>
                <dd className="mt-0.5 text-[15px] font-semibold text-foreground">{f.value}</dd>
              </div>
            ))}
          </dl>

          {t.short_description ? (
            <p className="mt-8 text-[18px] text-foreground">{t.short_description}</p>
          ) : null}
          {t.description ? (
            <p className="mt-4 whitespace-pre-line text-[16px] text-muted-foreground">
              {t.description}
            </p>
          ) : null}

          {t.days.length > 0 ? (
            <section className="mt-10">
              <h2 className="h2-display text-foreground">{tp.program}</h2>
              <ol className="mt-5 flex flex-col gap-4 border-l-2 border-secondary pl-6">
                {t.days.map((d) => (
                  <li key={d.day_number} className="relative">
                    <span className="absolute -left-[33px] top-0.5 flex h-4 w-4 items-center justify-center rounded-full border-2 border-card bg-primary" />
                    <p className="text-[13px] font-semibold uppercase tracking-wide text-primary">
                      {tp.day.replace("{n}", String(d.day_number))}
                    </p>
                    {d.title ? (
                      <p className="mt-0.5 text-[17px] font-bold text-foreground">{d.title}</p>
                    ) : null}
                    {d.description ? (
                      <p className="mt-1 whitespace-pre-line text-[15px] text-muted-foreground">
                        {d.description}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {t.included.length || t.not_included.length || t.what_to_bring.length ? (
            <section className="mt-10 grid gap-6 sm:grid-cols-2">
              <List title={tp.included} items={t.included} icon={Check} tone="text-success" />
              <List
                title={tp.notIncluded}
                items={t.not_included}
                icon={X}
                tone="text-muted-foreground"
              />
              <List
                title={tp.whatToBring}
                items={t.what_to_bring}
                icon={Backpack}
                tone="text-primary"
              />
            </section>
          ) : null}

          {t.requirements ? (
            <section className="mt-10">
              <h2 className="h3-display text-foreground">{tp.requirements}</h2>
              <p className="mt-2 whitespace-pre-line text-[15px] text-muted-foreground">
                {t.requirements}
              </p>
            </section>
          ) : null}
          {t.status === "published" ? <TourReviews tourId={t.id} /> : null}
        </div>

        <aside className="lg:sticky lg:top-28 lg:self-start">
          {t.status === "published" ? (
            <BookingCard tour={t} />
          ) : (
            <div className="rounded-[16px] border border-border bg-card p-6 text-[15px] text-muted-foreground shadow-[var(--shadow-card)]">
              {tp.preview}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}

function List({
  title,
  items,
  icon: Icon,
  tone,
}: {
  title: string;
  items: string[];
  icon: typeof Check;
  tone: string;
}) {
  if (items.length === 0) return null;
  return (
    <div>
      <h3 className="text-[17px] font-bold text-foreground">{title}</h3>
      <ul className="mt-3 flex flex-col gap-2">
        {items.map((item) => (
          <li key={item} className="flex gap-2 text-[15px] text-foreground">
            <Icon className={cn("mt-0.5 h-4 w-4 shrink-0", tone)} />
            {item}
          </li>
        ))}
      </ul>
    </div>
  );
}
