import { ChevronRight, Loader2 } from "lucide-react";
import type { ReactNode } from "react";
import { Tag } from "@/components/admin/AdminUi";
import { ErrorBlock } from "@/components/LoadingBlock";
import ru from "@/i18n/ru";
import staffTexts from "@/i18n/staffTexts";
import { formatDateTime } from "@/lib/admin";
import { formatPrice } from "@/lib/organizer";
import {
  diffItems,
  diffWords,
  sameValue,
  useTourDiff,
  type DiffDay,
  type DiffTranslation,
  type TourSnapshot,
} from "@/lib/tourDiff";
import { cn } from "@/lib/utils";

const t = staffTexts.admin.tourDiff;
const f = t.fields;

type Section = { key: string; title: string; changed: boolean; body: ReactNode };

/**
 * «Что изменилось» (docs/moderators.md): the tour against the version
 * moderation accepted last, by section. Unchanged sections are folded; text
 * is compared word by word, photos by thumbnails, the price is shown large.
 */
export function TourDiff({ tourId }: { tourId: string }) {
  const diff = useTourDiff(tourId, true);

  if (diff.isPending) {
    return (
      <div className="flex items-center gap-2 py-6 text-[14px] text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" />
        {t.loading}
      </div>
    );
  }
  if (diff.isError) return <ErrorBlock onRetry={() => void diff.refetch()} />;

  const { base, base_at, current } = diff.data;
  if (!base || !current) {
    return (
      <p
        className="rounded-[12px] border border-border bg-card p-4 text-[15px] text-muted-foreground"
        data-testid="tour-diff-none"
      >
        {t.noBase}
      </p>
    );
  }

  const sections = buildSections(base, current);
  const changed = sections.filter((s) => s.changed).length;

  return (
    <div className="flex flex-col gap-3" data-testid="tour-diff">
      <p className="text-[14px] text-muted-foreground">
        {base_at ? t.since.replace("{date}", formatDateTime(base_at)) : null}{" "}
        <span className="font-semibold text-foreground">
          {changed ? t.changedCount.replace("{n}", String(changed)) : t.noChanges}
        </span>
      </p>
      {sections.map((s) =>
        s.changed ? (
          <section
            key={s.key}
            data-testid={`diff-${s.key}`}
            data-changed="true"
            className="rounded-[12px] border border-warning/40 bg-card p-4 shadow-[var(--shadow-card)]"
          >
            <h3 className="flex items-center gap-2 text-[16px] font-bold text-foreground">
              {s.title}
              <Tag tone="warning">{t.changed}</Tag>
            </h3>
            <div className="mt-3 flex flex-col gap-3">{s.body}</div>
          </section>
        ) : (
          <details
            key={s.key}
            data-testid={`diff-${s.key}`}
            data-changed="false"
            className="group rounded-[12px] border border-border bg-card px-4 py-3"
          >
            <summary className="flex min-h-8 cursor-pointer list-none items-center gap-2 text-[15px] font-semibold text-foreground [&::-webkit-details-marker]:hidden">
              <ChevronRight className="h-4 w-4 text-muted-foreground transition-transform duration-150 group-open:rotate-90" />
              {s.title}
              <span className="text-[13px] font-normal text-muted-foreground">{t.unchanged}</span>
            </summary>
            <div className="mt-3 flex flex-col gap-3">{s.body}</div>
          </details>
        ),
      )}
    </div>
  );
}

/* ---------------- sections ---------------- */

function buildSections(a: TourSnapshot, b: TourSnapshot): Section[] {
  const aw = a.world;
  const bw = b.world;
  const stop = (s: { country: string | null; city: string | null; nights: number | null }) =>
    [s.country, s.city].filter(Boolean).join(", ") +
    (s.nights ? ` · ${t.nights.replace("{n}", String(s.nights))}` : "");
  const flag = (v: boolean | null | undefined) => (v == null ? null : v ? t.yes : t.no);

  const details: [string, ReactNode, ReactNode][] = [
    [f.format, label(t.formats, a.details?.format), label(t.formats, b.details?.format)],
    [
      f.difficulty,
      label(ru.tourPage.difficulty, a.details?.difficulty),
      label(ru.tourPage.difficulty, b.details?.difficulty),
    ],
    [f.duration_hours, a.details?.duration_hours, b.details?.duration_hours],
    [f.min_participants, a.details?.min_participants, b.details?.min_participants],
    [f.max_participants, a.details?.max_participants, b.details?.max_participants],
    [f.min_age, a.details?.min_age, b.details?.min_age],
    [f.start_point, a.details?.start_point, b.details?.start_point],
    [f.end_point, a.details?.end_point, b.details?.end_point],
  ];
  const worldRows: [string, ReactNode, ReactNode][] = [
    [f.includes_flight, flag(aw?.includes_flight), flag(bw?.includes_flight)],
    [f.includes_transfer, flag(aw?.includes_transfer), flag(bw?.includes_transfer)],
    [f.includes_insurance, flag(aw?.includes_insurance), flag(bw?.includes_insurance)],
    [f.hotel_stars, aw?.hotel_stars, bw?.hotel_stars],
    [f.meal_plan, label(ru.world.meals, aw?.meal_plan), label(ru.world.meals, bw?.meal_plan)],
  ];
  const langs = [
    ...new Set([...Object.keys(a.translations ?? {}), ...Object.keys(b.translations ?? {})]),
  ].sort();

  return [
    {
      key: "title",
      title: t.sections.title,
      changed: !sameValue(a.title, b.title),
      body: <Words before={a.title} after={b.title} />,
    },
    {
      key: "descriptions",
      title: t.sections.descriptions,
      changed:
        !sameValue(a.short_description, b.short_description) ||
        !sameValue(a.description, b.description),
      body: (
        <>
          <TextField
            label={f.short_description}
            before={a.short_description}
            after={b.short_description}
          />
          <TextField label={f.description} before={a.description} after={b.description} />
        </>
      ),
    },
    {
      key: "kind",
      title: t.sections.kind,
      changed: !sameValue(a.kind, b.kind),
      body: <Items before={a.kind} after={b.kind} />,
    },
    {
      key: "places",
      title: t.sections.places,
      changed: !sameValue(a.places, b.places) || !sameValue(aw, bw),
      body: (
        <>
          <Field label={f.places}>
            <Items before={a.places} after={b.places} />
          </Field>
          {(aw?.stops?.length ?? 0) + (bw?.stops?.length ?? 0) > 0 ? (
            <Field label={f.stops}>
              <Items before={(aw?.stops ?? []).map(stop)} after={(bw?.stops ?? []).map(stop)} />
            </Field>
          ) : null}
          {(aw?.activities?.length ?? 0) + (bw?.activities?.length ?? 0) > 0 ? (
            <Field label={f.activities}>
              <Items before={aw?.activities ?? []} after={bw?.activities ?? []} />
            </Field>
          ) : null}
          {(aw?.custom_activities?.length ?? 0) + (bw?.custom_activities?.length ?? 0) > 0 ? (
            <Field label={f.custom_activities}>
              <Items before={aw?.custom_activities ?? []} after={bw?.custom_activities ?? []} />
            </Field>
          ) : null}
          <Rows rows={worldRows} />
        </>
      ),
    },
    {
      key: "photos",
      title: t.sections.photos,
      changed: !sameValue(a.photos, b.photos),
      body: <Photos before={a.photos ?? []} after={b.photos ?? []} />,
    },
    {
      key: "details",
      title: t.sections.details,
      changed: !sameValue(a.price_kgs, b.price_kgs) || !sameValue(a.details, b.details),
      body: (
        <>
          <Price before={a.price_kgs} after={b.price_kgs} />
          <Rows rows={details} />
          <TextField
            label={f.requirements}
            before={a.details?.requirements ?? null}
            after={b.details?.requirements ?? null}
          />
        </>
      ),
    },
    {
      key: "program",
      title: t.sections.program,
      changed: !sameValue(a.program, b.program),
      body: <Program before={a.program ?? []} after={b.program ?? []} />,
    },
    {
      key: "lists",
      title: t.sections.lists,
      changed: !sameValue(a.lists, b.lists),
      body: (
        <>
          {(
            [
              [f.included, "included"],
              [f.not_included, "not_included"],
              [f.what_to_bring, "what_to_bring"],
            ] as const
          )
            .filter(([, key]) => a.lists?.[key]?.length || b.lists?.[key]?.length)
            .map(([name, key]) => (
              <Field key={key} label={name}>
                <Items before={a.lists?.[key] ?? []} after={b.lists?.[key] ?? []} />
              </Field>
            ))}
        </>
      ),
    },
    {
      key: "translations",
      title: t.sections.translations,
      changed: !sameValue(a.translations ?? {}, b.translations ?? {}),
      body: langs.length ? (
        langs.map((lang) => (
          <Translation
            key={lang}
            lang={lang}
            before={a.translations?.[lang] ?? null}
            after={b.translations?.[lang] ?? null}
          />
        ))
      ) : (
        <p className="text-[14px] text-muted-foreground">{t.noTranslations}</p>
      ),
    },
  ];
}

function label(names: Record<string, string>, value: string | null | undefined) {
  return value ? (names[value] ?? value) : null;
}

/* ---------------- pieces ---------------- */

function Field({ label: name, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <p className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
        {name}
      </p>
      <div className="mt-1">{children}</div>
    </div>
  );
}

/** Text word by word: added in green, removed struck out in red. */
function Words({ before, after }: { before: string | null; after: string | null }) {
  if (!before && !after) return <span className="text-muted-foreground">{t.empty}</span>;
  return (
    <p className="whitespace-pre-wrap break-words text-[15px] leading-relaxed text-foreground">
      {diffWords(before, after).map((p, k) =>
        p.kind === "same" ? (
          <span key={k}>{p.value}</span>
        ) : p.kind === "added" ? (
          <ins key={k} className="rounded-[3px] bg-success/15 text-success no-underline">
            {p.value}
          </ins>
        ) : (
          <del key={k} className="rounded-[3px] bg-destructive/10 text-destructive line-through">
            {p.value}
          </del>
        ),
      )}
    </p>
  );
}

function TextField(props: { label: string; before: string | null; after: string | null }) {
  // Empty before and after: nothing to read.
  if (!props.before && !props.after) return null;
  return (
    <Field label={props.label}>
      <Words before={props.before} after={props.after} />
    </Field>
  );
}

/** A list: kept items plain, added and removed marked. */
function Items({ before, after }: { before: string[] | null; after: string[] | null }) {
  const pieces = diffItems(before, after);
  if (!pieces.length) return <span className="text-[15px] text-muted-foreground">{t.empty}</span>;
  return (
    <ul className="flex flex-col gap-1 text-[15px]">
      {pieces.map((p, k) => (
        <li
          key={k}
          className={cn(
            "rounded-[6px] px-2 py-0.5",
            p.kind === "added" && "bg-success/15 text-success",
            p.kind === "removed" && "bg-destructive/10 text-destructive line-through",
            p.kind === "same" && "text-foreground",
          )}
        >
          {p.kind === "added" ? <ins className="no-underline">+ {p.value}</ins> : null}
          {p.kind === "removed" ? <del>− {p.value}</del> : null}
          {p.kind === "same" ? p.value : null}
        </li>
      ))}
    </ul>
  );
}

/** Fields that changed: was → now; unchanged ones are left out. */
function Rows({ rows }: { rows: [string, ReactNode, ReactNode][] }) {
  const changed = rows.filter(([, x, y]) => !sameValue(x, y));
  if (!changed.length) return null;
  return (
    <dl className="grid grid-cols-[minmax(0,auto)_1fr] gap-x-4 gap-y-1.5 text-[15px]">
      {changed.map(([name, x, y]) => (
        <div key={name} className="contents">
          <dt className="text-muted-foreground">{name}</dt>
          <dd className="min-w-0">
            <del className="text-destructive">{x ?? t.empty}</del>
            {" → "}
            <ins className="font-semibold text-success no-underline">{y ?? t.empty}</ins>
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Price({ before, after }: { before: number | null; after: number | null }) {
  const show = (v: number | null) =>
    v == null ? t.empty : t.price.replace("{price}", formatPrice(v));
  if (sameValue(before, after)) {
    return (
      <p className="text-[15px] text-foreground">
        <span className="text-muted-foreground">{f.price}: </span>
        {show(after)}
      </p>
    );
  }
  return (
    <div data-testid="diff-price" className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
      <span className="text-[15px] text-muted-foreground">{f.price}</span>
      <del className="text-[22px] font-semibold text-destructive">{show(before)}</del>
      <span className="text-[22px] text-muted-foreground">→</span>
      <ins className="text-[26px] font-bold text-success no-underline">{show(after)}</ins>
    </div>
  );
}

function Photos({ before, after }: { before: string[]; after: string[] }) {
  const added = after.filter((u) => !before.includes(u));
  const removed = before.filter((u) => !after.includes(u));
  const kept = after.length - added.length;
  const moved = !added.length && !removed.length && !sameValue(before, after);
  return (
    <div className="flex flex-col gap-3">
      {added.length ? (
        <Field label={t.photosAdded}>
          <Thumbs urls={added} tone="added" />
        </Field>
      ) : null}
      {removed.length ? (
        <Field label={t.photosRemoved}>
          <Thumbs urls={removed} tone="removed" />
        </Field>
      ) : null}
      <p className="text-[14px] text-muted-foreground">
        {t.photosSame.replace("{n}", String(kept))}
        {moved ? ` · ${t.photosOrder}` : null}
      </p>
      {!added.length && !removed.length ? <Thumbs urls={after} tone="same" /> : null}
    </div>
  );
}

function Thumbs({ urls, tone }: { urls: string[]; tone: "added" | "removed" | "same" }) {
  return (
    <ul className="flex flex-wrap gap-2">
      {urls.map((url) => (
        <li key={url}>
          <img
            src={url}
            alt=""
            loading="lazy"
            data-photo={tone}
            className={cn(
              "h-20 w-28 rounded-[8px] object-cover",
              tone === "added" && "ring-2 ring-success",
              tone === "removed" && "opacity-60 ring-2 ring-destructive grayscale",
            )}
          />
        </li>
      ))}
    </ul>
  );
}

/** Days side by side by their number; a day added or removed as a whole. */
function Program({ before, after }: { before: DiffDay[]; after: DiffDay[] }) {
  const days = Math.max(before.length, after.length);
  if (!days) return <span className="text-[15px] text-muted-foreground">{t.empty}</span>;
  return (
    <ol className="flex flex-col gap-3">
      {Array.from({ length: days }, (_, k) => {
        const a = before[k] ?? null;
        const b = after[k] ?? null;
        const same = sameValue(a, b);
        return (
          <li key={k} className={cn(same && "opacity-70")}>
            <p className="text-[14px] font-semibold text-foreground">
              {t.day.replace("{n}", String(k + 1))}
              {!a ? <span className="ml-2 text-success">{t.dayAdded}</span> : null}
              {!b ? <span className="ml-2 text-destructive">{t.dayRemoved}</span> : null}
            </p>
            <Words before={a?.title ?? null} after={b?.title ?? null} />
            {a?.description || b?.description ? (
              <Words before={a?.description ?? null} after={b?.description ?? null} />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

function Translation({
  lang,
  before,
  after,
}: {
  lang: string;
  before: DiffTranslation | null;
  after: DiffTranslation | null;
}) {
  const name = (t.langs as Record<string, string>)[lang] ?? lang;
  const same = sameValue(before, after);
  const texts: [string, keyof DiffTranslation][] = [
    [f.title, "title"],
    [f.short_description, "short_description"],
    [f.description, "description"],
    [f.requirements, "requirements"],
  ];
  const lists: [string, "included" | "not_included" | "what_to_bring"][] = [
    [f.included, "included"],
    [f.not_included, "not_included"],
    [f.what_to_bring, "what_to_bring"],
  ];
  return (
    <div className="rounded-[10px] border border-border p-3" data-testid={`diff-lang-${lang}`}>
      <p className="text-[15px] font-bold text-foreground">
        {name}{" "}
        <span className="text-[13px] font-normal text-muted-foreground">
          {!before ? t.translationAdded : !after ? t.translationRemoved : same ? t.unchanged : null}
        </span>
      </p>
      <div className="mt-2 flex flex-col gap-3">
        {texts
          .filter(([, key]) => before?.[key] || after?.[key])
          .map(([title, key]) => (
            <TextField
              key={key}
              label={title}
              before={(before?.[key] as string | null) ?? null}
              after={(after?.[key] as string | null) ?? null}
            />
          ))}
        {lists
          .filter(([, key]) => before?.[key]?.length || after?.[key]?.length)
          .map(([title, key]) => (
            <Field key={key} label={title}>
              <Items before={before?.[key] ?? []} after={after?.[key] ?? []} />
            </Field>
          ))}
        {!sameValue(before?.program ?? [], after?.program ?? []) ? (
          <Field label={t.sections.program}>
            <Program before={before?.program ?? []} after={after?.program ?? []} />
          </Field>
        ) : null}
      </div>
    </div>
  );
}
