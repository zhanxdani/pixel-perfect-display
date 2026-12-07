import { Link } from "@tanstack/react-router";
import { ArrowRight, EyeOff, Home, LayoutGrid, MapPin, Users, Wallet } from "lucide-react";
import type { ReactNode } from "react";
import { NomadHomeGrid } from "@/components/homes/HomeCard";
import { ErrorBlock } from "@/components/LoadingBlock";
import { formatNumberIn, refName, routeTo, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { HOME_KINDS, useHomesOn } from "@/lib/homes";
import {
  hasHomesFilters,
  HOMES_GUEST_OPTIONS,
  HOMES_PRICE_OPTIONS,
  homesRegionId,
  useNomadHomes,
  type HomesSearch,
  type NomadHomesPage as HomesPageData,
} from "@/lib/nomadHomes";
import { useRegions, type RegionRow } from "@/lib/organizer";
import { useFlagRollouts } from "@/lib/siteFlags";
import { isStaff } from "@/lib/staff";
import { cn } from "@/lib/utils";

export type NomadHomesLoaderData = { page: HomesPageData | null; regions: RegionRow[] };

type Patch = { [K in keyof HomesSearch]?: HomesSearch[K] | undefined };

/**
 * /nomad-homes, /en/nomad-homes, /ky/nomad-homes — «Дом кочевника»
 * (docs/nomad-homes.md, «Гостям»): the kinds, the region, the guests and the
 * price per night, the cards and «Показать ещё». Every filter is in the
 * address. While the section is closed, visitors see that it is.
 */
export function NomadHomesPage({
  search,
  initial,
  onSearch,
}: {
  search: HomesSearch;
  initial: NomadHomesLoaderData;
  onSearch: (patch: Patch) => void;
}) {
  const lang = useLang();
  const t = useT().homes;
  const regions = useRegions(initial.regions.length ? initial.regions : null).data ?? [];
  const regionId = homesRegionId(regions, search.region);
  // The flag decides on the server for a guest; a staff member is known in
  // the browser only, and then the list is read again.
  const on = useHomesOn();
  const loaderPage = initial.page && initial.page.open === on ? initial.page : null;
  const homes = useNomadHomes(lang, search, regionId, on, loaderPage);
  const pages = homes.data?.pages ?? [];
  const first = pages[0];
  const items = pages.flatMap((p) => p.items);
  const total = first?.total ?? 0;
  const filtered = hasHomesFilters(search);
  const staffOnly = useFlagRollouts().nomad_homes?.audience === "staff";
  const { profile } = useAuth();

  if (first && !first.open) return <HomesClosed />;

  return (
    <div className="container-page section-y">
      {staffOnly && isStaff(profile) ? (
        <p
          className="mb-4 flex items-start gap-2.5 rounded-[12px] border border-warning/40 bg-warning/10 px-4 py-3 text-[14px] font-medium text-foreground"
          data-testid="homes-staff-note"
        >
          <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
          {t.closed.staffNote}
        </p>
      ) : null}
      <section className="relative overflow-hidden rounded-[24px] bg-secondary px-5 py-8 sm:px-8 md:px-12 md:py-12">
        <div className="flex items-start gap-4 md:items-center md:gap-6">
          <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full border-2 border-card bg-card text-primary shadow-[var(--shadow-card)] md:h-20 md:w-20">
            <Home className="h-7 w-7 md:h-9 md:w-9" aria-hidden />
          </span>
          <div className="min-w-0">
            <h1 className="h1-display text-foreground">{t.title}</h1>
            <p className="mt-2 max-w-2xl text-[16px] text-muted-foreground md:text-[18px]">
              {t.subtitle}
            </p>
          </div>
        </div>
      </section>

      <nav aria-label={t.filters.kind} className="mt-6">
        <ul className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0">
          <li className="shrink-0">
            <Chip active={!search.kind} onClick={() => onSearch({ kind: undefined })}>
              <LayoutGrid className="h-4 w-4" aria-hidden />
              {t.filters.allKinds}
            </Chip>
          </li>
          {HOME_KINDS.map((k) => (
            <li key={k} className="shrink-0">
              <Chip
                active={search.kind === k}
                onClick={() => onSearch({ kind: search.kind === k ? undefined : k })}
                testId={`homes-kind-${k}`}
              >
                {t.kinds[k]}
              </Chip>
            </li>
          ))}
        </ul>
      </nav>

      <div
        className="mt-5 flex flex-wrap items-center gap-3"
        aria-label={t.filters.label}
        role="group"
      >
        <Select
          label={t.filters.region}
          icon={MapPin}
          value={search.region ?? ""}
          onChange={(v) => onSearch({ region: v || undefined })}
          testId="homes-region"
        >
          <option value="">{t.filters.allRegions}</option>
          {regions.map((r) => (
            <option key={r.id} value={r.slug}>
              {refName(lang, r)}
            </option>
          ))}
        </Select>
        <Select
          label={t.filters.guests}
          icon={Users}
          value={search.guests ? String(search.guests) : ""}
          onChange={(v) => onSearch({ guests: v ? Number(v) : undefined })}
          testId="homes-guests"
        >
          <option value="">
            {t.filters.guests}: {t.filters.anyGuests.toLowerCase()}
          </option>
          {withValue(HOMES_GUEST_OPTIONS, search.guests).map((n) => (
            <option key={n} value={n}>
              {t.filters.guests}: {t.filters.guestsFrom.replace("{n}", String(n))}
            </option>
          ))}
        </Select>
        <Select
          label={t.filters.price}
          icon={Wallet}
          value={search.price ? String(search.price) : ""}
          onChange={(v) => onSearch({ price: v ? Number(v) : undefined })}
          testId="homes-price"
        >
          <option value="">
            {t.filters.price}: {t.filters.anyPrice.toLowerCase()}
          </option>
          {withValue(HOMES_PRICE_OPTIONS, search.price).map((p) => (
            <option key={p} value={p}>
              {t.filters.priceUpTo.replace("{price}", formatNumberIn(lang, p))}
            </option>
          ))}
        </Select>
        {first && total > 0 ? (
          <p className="ml-auto text-[14px] text-muted-foreground" data-testid="homes-found">
            {t.found.replace("{n}", String(total))}
          </p>
        ) : null}
      </div>

      <section className="mt-6" aria-busy={homes.isFetching} data-testid="homes-list">
        {homes.isError ? (
          <ErrorBlock onRetry={() => void homes.refetch()} />
        ) : !first ? (
          <CardsSkeleton />
        ) : items.length === 0 ? (
          <div className="rounded-[16px] border border-dashed border-border bg-card px-5 py-10 text-center">
            <p
              className="mx-auto max-w-xl text-[16px] font-semibold text-foreground"
              data-testid="homes-empty"
            >
              {filtered ? t.empty : t.soon}
            </p>
            {filtered ? (
              <>
                <p className="mx-auto mt-1.5 max-w-xl text-[15px] text-muted-foreground">
                  {t.emptyText}
                </p>
                <button
                  type="button"
                  onClick={() =>
                    onSearch({
                      region: undefined,
                      guests: undefined,
                      price: undefined,
                      kind: undefined,
                    })
                  }
                  className="mt-4 inline-flex h-11 items-center rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground hover:bg-secondary"
                >
                  {t.filters.reset}
                </button>
              </>
            ) : null}
          </div>
        ) : (
          <>
            <NomadHomeGrid homes={items} />
            {homes.hasNextPage ? (
              <div className="mt-8 flex justify-center">
                <button
                  type="button"
                  disabled={homes.isFetchingNextPage}
                  onClick={() => void homes.fetchNextPage()}
                  className="inline-flex h-12 items-center rounded-[12px] border border-border bg-card px-6 text-[15px] font-semibold text-foreground hover:bg-secondary disabled:opacity-60"
                  data-testid="homes-more"
                >
                  {t.more}
                </button>
              </div>
            ) : null}
          </>
        )}
      </section>

      <section className="mt-14 flex flex-col items-start gap-4 rounded-[20px] border border-primary/30 bg-card p-6 shadow-[var(--shadow-card)] md:flex-row md:items-center md:justify-between md:p-8">
        <div className="min-w-0">
          <h2 className="text-[20px] font-bold leading-snug text-foreground md:text-[22px]">
            {t.hostCta.title}
          </h2>
          <p className="mt-1.5 max-w-2xl text-[15px] text-muted-foreground">{t.hostCta.text}</p>
        </div>
        <Link
          to="/organizer/homes/apply"
          data-testid="homes-host-link"
          className="press inline-flex h-12 shrink-0 items-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground hover:bg-primary/90"
        >
          {t.hostCta.link}
          <ArrowRight className="h-4 w-4" />
        </Link>
      </section>
    </div>
  );
}

/** The options with the address's own value, when it is not one of them. */
function withValue(options: readonly number[], value: number | undefined) {
  return value && !options.includes(value) ? [...options, value].sort((a, b) => a - b) : options;
}

function Chip({
  active,
  onClick,
  children,
  testId,
}: {
  active: boolean;
  onClick: () => void;
  children: ReactNode;
  testId?: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={active}
      onClick={onClick}
      data-testid={testId}
      className={cn(
        "press inline-flex h-11 items-center gap-2 whitespace-nowrap rounded-full border px-4 text-[14px] font-semibold transition-colors duration-150",
        active
          ? "border-primary bg-primary text-primary-foreground"
          : "border-border bg-card text-foreground hover:bg-secondary",
      )}
    >
      {children}
    </button>
  );
}

function Select({
  label,
  icon: Icon,
  value,
  onChange,
  children,
  testId,
}: {
  label: string;
  icon: typeof MapPin;
  value: string;
  onChange: (value: string) => void;
  children: ReactNode;
  testId: string;
}) {
  return (
    <label className="relative">
      <span className="sr-only">{label}</span>
      <Icon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        data-testid={testId}
        className="h-11 max-w-[260px] appearance-none rounded-[12px] border border-input bg-card pl-9 pr-8 text-[15px] font-medium text-foreground focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/20"
      >
        {children}
      </select>
    </label>
  );
}

/** The section is closed for the one looking (the flag `nomad_homes`). */
export function HomesClosed() {
  const lang = useLang();
  const t = useT().homes.closed;
  return (
    <div className="container-page py-16 md:py-24" data-testid="homes-closed">
      <div className="mx-auto flex max-w-xl flex-col items-center text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-[16px] bg-secondary text-primary">
          <Home className="h-7 w-7" aria-hidden />
        </span>
        <h1 className="h2-display mt-5 text-foreground">{t.title}</h1>
        <p className="mt-3 text-[17px] text-muted-foreground">{t.text}</p>
        <Link
          to={routeTo(lang, "/tours")}
          className="mt-8 inline-flex h-12 items-center justify-center rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {t.tours}
        </Link>
      </div>
    </div>
  );
}

function CardsSkeleton() {
  return (
    <ul className="grid grid-cols-2 gap-3 sm:gap-5 md:grid-cols-3 lg:grid-cols-4" aria-hidden>
      {Array.from({ length: 8 }, (_, i) => (
        <li key={i} className="overflow-hidden rounded-[16px] border border-border bg-card">
          <div className="image-placeholder relative aspect-[4/3]" />
          <div className="space-y-2 p-4">
            <div className="h-4 w-3/4 rounded bg-muted" />
            <div className="h-4 w-1/2 rounded bg-muted" />
          </div>
        </li>
      ))}
    </ul>
  );
}
