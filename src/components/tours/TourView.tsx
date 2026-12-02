import { Link } from "@tanstack/react-router";
import { Backpack, Check, ImageOff, Languages, MapPin, X } from "lucide-react";
import type { ReactNode } from "react";
import { TourPackCard } from "@/components/kochkor/TourPackCard";
import { LikeButton } from "@/components/tours/LikeButton";
import { TourFriendsPill } from "@/components/social/SocialBits";
import { TourGallery } from "@/components/tours/TourGallery";
import { TourWeather } from "@/components/tours/TourWeather";
import { BookingCard } from "@/components/booking/BookingCard";
import { EsimSuggestion, WorldDetails, WorldPlaceLine } from "@/components/world/WorldDetails";
import { TourReviews } from "@/components/reviews/TourReviews";
import { formatDurationIn, routeTo, useLang, useT } from "@/i18n";
import type { PublicTour } from "@/lib/booking";
import type { PublicReview } from "@/lib/reviews";
import { cn } from "@/lib/utils";
import { keepWords } from "@/lib/typography";
import { routeByCountry, WORLD_CATEGORY_SLUG } from "@/lib/world";

/**
 * The tour page body (gallery, facts, program, lists, reviews and the booking
 * column). Used by the public page and by the admin preview.
 */
export function TourView({
  tour: t,
  reviews,
  banner,
  aside,
}: {
  tour: PublicTour;
  /** The tour's reviews read on the server, so they are in the page's HTML. */
  reviews?: PublicReview[] | undefined;
  /** Shown above the page. Defaults to the preview note for unpublished tours; null hides it. */
  banner?: ReactNode;
  /** The right column. Defaults to the booking card (or the preview note). */
  aside?: ReactNode;
}) {
  const lang = useLang();
  const dict = useT();
  const tp = dict.tourPage;
  const facts: { label: string; value: string }[] = [];
  if (t.duration_hours)
    facts.push({ label: tp.facts.duration, value: formatDurationIn(lang, t.duration_hours) });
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
    value: t.format === "individual" ? dict.catalog.individual : dict.catalog.group,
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

  const defaultBanner =
    t.status !== "published" ? (
      <p className="mb-6 rounded-[12px] border border-warning/30 bg-warning/10 px-4 py-3 text-[15px] text-foreground">
        {tp.preview}
      </p>
    ) : null;

  return (
    <>
      {banner === undefined ? defaultBanner : banner}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_360px] lg:gap-12">
        <div className="min-w-0">
          <TourGallery
            photos={t.photos.length ? t.photos : t.cover_url ? [t.cover_url] : []}
            title={t.title}
          />

          {t.world && t.world.stops.length > 0 ? (
            <WorldPlaceLine world={t.world} className="mt-8" />
          ) : null}
          {t.locations.length > 0 ? (
            <p
              className={cn(
                "flex items-center gap-1.5 text-[15px] text-muted-foreground",
                t.world?.stops.length ? "mt-1" : "mt-8",
              )}
            >
              <MapPin className="h-4 w-4 shrink-0" />
              {t.locations.join(", ")}
            </p>
          ) : null}
          <h1
            className={cn(
              "h1-display text-foreground",
              t.locations.length > 0 || t.world?.stops.length ? "mt-2" : "mt-8",
            )}
          >
            {keepWords(t.title)}
          </h1>
          <TranslationNote tour={t} />
          <div className="mt-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
            {t.organizer ? (
              <Link
                to={routeTo(lang, "/organizers/$slug")}
                params={{ slug: t.organizer.slug }}
                className="inline-flex min-h-10 items-center text-[15px] font-semibold text-primary hover:underline"
              >
                {t.organizer.display_name}
              </Link>
            ) : (
              <span />
            )}
            {/* 👍 (docs/top-picks.md, «👍 и Популярное»): only a tour on the site. */}
            {t.status === "published" ? (
              <LikeButton
                tourId={t.id}
                tour={{
                  id: t.id,
                  title: t.title,
                  min_participants: t.min_participants,
                  max_participants: t.max_participants,
                }}
              />
            ) : null}
          </div>
          {/* Friends who want to go here too (docs/social.md). */}
          {t.status === "published" ? <TourFriendsPill tourId={t.id} className="mt-3" /> : null}

          <dl className="mt-6 grid grid-cols-2 gap-4 rounded-[16px] border border-border bg-card p-5 sm:grid-cols-3">
            {facts.map((f) => (
              <div key={f.label}>
                <dt className="text-[13px] text-muted-foreground">{f.label}</dt>
                <dd className="mt-0.5 text-[15px] font-semibold text-foreground">{f.value}</dd>
              </div>
            ))}
          </dl>
          <MoreTours tour={t} />

          {t.short_description ? (
            <p className="mt-8 text-[18px] text-foreground">{t.short_description}</p>
          ) : null}
          {t.description ? (
            <p className="mt-4 wrap-anywhere whitespace-pre-line text-[16px] text-muted-foreground">
              {t.description}
            </p>
          ) : null}

          {t.world ? (
            <div className="mt-10">
              <WorldDetails world={t.world} />
            </div>
          ) : null}
          {t.world && t.status === "published" ? (
            <div className="mt-6 empty:hidden">
              <EsimSuggestion world={t.world} />
            </div>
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
                      <p className="mt-1 wrap-anywhere whitespace-pre-line text-[15px] text-muted-foreground">
                        {d.description}
                      </p>
                    ) : null}
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {t.included.length || t.not_included.length || t.what_to_bring.length ? (
            <section className="mt-10 grid grid-cols-1 gap-6 sm:grid-cols-2">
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

          {/* «Погода и сезон» behind the flag weather_widget (docs/weather.md). */}
          <TourWeather tour={t} className="mt-8" />

          {/* The ram's packing list for this tour (docs/kochkor-helper.md). */}
          <TourPackCard tour={t} className="mt-8" />

          {t.requirements ? (
            <section className="mt-10">
              <h2 className="h3-display text-foreground">{tp.requirements}</h2>
              <p className="mt-2 wrap-anywhere whitespace-pre-line text-[15px] text-muted-foreground">
                {t.requirements}
              </p>
            </section>
          ) : null}
          {t.status === "published" ? (
            <div id="reviews" className="scroll-mt-24">
              <TourReviews tourId={t.id} initial={reviews} />
            </div>
          ) : null}
        </div>

        <aside className="lg:sticky lg:top-28 lg:self-start">
          {aside !== undefined ? (
            aside
          ) : t.status === "published" ? (
            <BookingCard tour={t} />
          ) : (
            <div className="rounded-[16px] border border-border bg-card p-6 text-[15px] text-muted-foreground shadow-[var(--shadow-card)]">
              {tp.preview}
            </div>
          )}
        </aside>
      </div>
    </>
  );
}

/**
 * Where the texts come from, on pages in another language (get_tour_page):
 * an automatic translation, or the original when there is no translation.
 */
function TranslationNote({ tour }: { tour: PublicTour }) {
  const lang = useLang();
  const t = useT();
  const i = tour.i18n;
  if (!i) return null;
  const text =
    i.is_translated && i.translation_source === "auto"
      ? t.tourPage.translatedAuto
      : !i.is_translated && i.original_language !== lang
        ? t.tourPage.originalNote.replace("{lang}", t.langNames[i.original_language])
        : null;
  if (!text) return null;
  return (
    <p className="mt-2 flex w-fit items-center gap-1.5 rounded-full bg-secondary px-3 py-1 text-[13px] font-medium text-muted-foreground">
      <Languages className="h-3.5 w-3.5" />
      {text}
    </p>
  );
}

/**
 * «Ещё туры: Чуйская область · Конные туры» — the catalog filtered by the
 * tour's region or category; a trip abroad: by each of its countries too.
 */
function MoreTours({ tour: t }: { tour: PublicTour }) {
  const lang = useLang();
  const tp = useT().tourPage;
  const world = (t.categories ?? []).find((c) => c.slug === WORLD_CATEGORY_SLUG);
  const links = [
    ...(world
      ? routeByCountry(t.world?.stops ?? [])
          .filter((c, i, all) => all.findIndex((x) => x.country === c.country) === i)
          .map((c) => ({
            key: `w:${c.country}`,
            name: c.country_name,
            search: { category: world.id, country: c.country },
          }))
      : []),
    ...(t.regions ?? []).map((r) => ({ key: `r:${r.id}`, name: r.name, search: { region: r.id } })),
    ...(t.categories ?? []).map((c) => ({
      key: `c:${c.id}`,
      name: c.name,
      search: { category: c.id },
    })),
  ];
  if (!links.length) return null;
  return (
    <nav aria-label={tp.moreTours} className="mt-4 flex flex-wrap items-center gap-2">
      <span className="text-[14px] text-muted-foreground">{tp.moreTours}:</span>
      {links.map((l) => (
        <Link
          key={l.key}
          to={routeTo(lang, "/tours")}
          search={l.search}
          className="chip transition-colors duration-150 hover:bg-secondary/70"
        >
          {l.name}
        </Link>
      ))}
    </nav>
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
