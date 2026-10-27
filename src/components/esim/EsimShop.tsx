import { Link, useNavigate, useRouterState, useSearch } from "@tanstack/react-router";
import { ArrowLeft, Check, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { accountPath } from "@/components/account/paths";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { UNITS, count, routeTo, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import {
  UNIT_PACKAGE,
  countriesCount,
  destinationFlag,
  destinationName,
  esimErrorText,
  formatUsd,
  isCountryCode,
  packageTitle,
  useCreateEsimOrder,
  useEsimPackages,
  type EsimDestination,
  type EsimPackage,
} from "@/lib/esim";
import { cn } from "@/lib/utils";

const primaryButton =
  "inline-flex h-12 w-full items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90 disabled:opacity-60";
const secondaryButton =
  "inline-flex h-12 w-full items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary";

/**
 * /esim when sales are open (docs/extra.md): destinations → packages (?to=GE)
 * → an order. Guests are asked to sign in: the eSIM lives in the account.
 */
export function EsimShop({ destinations }: { destinations: EsimDestination[] }) {
  const dict = useT();
  const t = dict.esim.shop;
  const { to } = useSearch({ strict: false }) as { to?: string };
  return (
    <div className="container-page section-y">
      <header className="max-w-2xl">
        <h1 className="h1-display text-foreground">{dict.extra.esimPage.title}</h1>
        <p className="mt-5 text-[17px] text-muted-foreground">{t.lead}</p>
      </header>
      <div className="mt-10">
        {to ? <Packages code={to} /> : <Destinations list={destinations} />}
      </div>
      <section aria-labelledby="esim-how" className="mt-14 max-w-3xl">
        <h2 id="esim-how" className="h3-display text-foreground">
          {t.howTitle}
        </h2>
        <ol className="mt-4 grid gap-3 md:grid-cols-3">
          {[t.how1, t.how2, t.how3].map((step, i) => (
            <li key={step} className="rounded-[16px] border border-border bg-card p-5 text-[15px]">
              <span className="mb-2 flex h-8 w-8 items-center justify-center rounded-full bg-secondary font-semibold text-primary">
                {i + 1}
              </span>
              {step}
            </li>
          ))}
        </ol>
        <p className="mt-4 text-[14px] text-muted-foreground">{t.compat}</p>
      </section>
    </div>
  );
}

function Destinations({ list }: { list: EsimDestination[] }) {
  const lang = useLang();
  const t = useT().esim.shop;
  const [query, setQuery] = useState("");
  const named = useMemo(
    () =>
      list
        .map((d) => ({ ...d, name: destinationName(lang, d.code) }))
        .sort((a, b) => a.name.localeCompare(b.name, lang)),
    [list, lang],
  );
  const q = query.trim().toLowerCase();
  const shown = q
    ? named.filter((d) => d.name.toLowerCase().includes(q) || d.code.toLowerCase() === q)
    : named;
  const countries = shown.filter((d) => isCountryCode(d.code));
  const regions = shown.filter((d) => !isCountryCode(d.code));

  return (
    <div>
      <label className="block max-w-xl">
        <span className="text-[15px] font-semibold text-foreground">{t.searchLabel}</span>
        <span className="relative mt-2 block">
          <Search
            className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted-foreground"
            aria-hidden
          />
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t.searchPlaceholder}
            className="h-12 w-full rounded-[12px] border border-border bg-card pl-12 pr-4 text-[16px] text-foreground outline-none focus-visible:ring-2 focus-visible:ring-primary"
          />
        </span>
      </label>
      {shown.length === 0 ? (
        <p className="mt-8 text-[15px] text-muted-foreground">{t.nothingFound}</p>
      ) : null}
      {[
        { title: t.countries, items: countries },
        { title: t.regions, items: regions },
      ].map((group) =>
        group.items.length ? (
          <section key={group.title} className="mt-8">
            <h2 className="text-[13px] font-semibold uppercase tracking-wide text-muted-foreground">
              {group.title}
            </h2>
            <ul className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {group.items.map((d) => (
                <li key={d.code}>
                  <Link
                    to={routeTo(lang, "/esim")}
                    search={{ to: d.code }}
                    className="flex items-center gap-4 rounded-[16px] border border-border bg-card p-4 shadow-[var(--shadow-card)] transition-colors duration-150 hover:border-primary"
                  >
                    <span className="text-[28px] leading-none" aria-hidden>
                      {destinationFlag(d.code)}
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[16px] font-semibold text-foreground">
                        {d.name}
                      </span>
                      <span className="block text-[14px] text-muted-foreground">
                        {count(lang, d.packages, UNIT_PACKAGE)}
                        {d.countries > 1
                          ? ` · ${t.coversCountries.replace("{count}", countriesCount(lang, d.countries))}`
                          : ""}
                      </span>
                    </span>
                    <span className="shrink-0 text-[15px] font-semibold text-primary">
                      {t.from.replace("{price}", formatUsd(d.from_usd))}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null,
      )}
    </div>
  );
}

function Packages({ code }: { code: string }) {
  const lang = useLang();
  const t = useT().esim.shop;
  const packages = useEsimPackages(code);
  const [chosen, setChosen] = useState<EsimPackage | null>(null);
  const name = destinationName(lang, code);

  return (
    <div>
      <Link
        to={routeTo(lang, "/esim")}
        className="inline-flex items-center gap-2 text-[15px] font-medium text-primary hover:underline"
      >
        <ArrowLeft className="h-4 w-4" aria-hidden />
        {t.allDestinations}
      </Link>
      <h2 className="h2-display mt-4 text-foreground">
        <span aria-hidden>{destinationFlag(code)} </span>
        {t.packagesTitle.replace("{name}", name)}
      </h2>
      {packages.isPending ? (
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {[0, 1].map((i) => (
            <div key={i} className="h-56 animate-pulse rounded-[16px] bg-secondary" />
          ))}
        </div>
      ) : packages.isError ? (
        <p className="mt-6 text-[15px] text-destructive">{t.loadError}</p>
      ) : packages.data.length === 0 ? (
        <p className="mt-6 text-[15px] text-muted-foreground">{t.empty}</p>
      ) : (
        <ul className="mt-6 grid gap-4 md:grid-cols-2">
          {packages.data.map((p) => (
            <li key={p.id}>
              <PackageCard pkg={p} country={code} onBuy={() => setChosen(p)} />
            </li>
          ))}
        </ul>
      )}
      <BuyDialog pkg={chosen} onClose={() => setChosen(null)} />
    </div>
  );
}

function PackageCard({
  pkg,
  country,
  onBuy,
}: {
  pkg: EsimPackage;
  country: string;
  onBuy: () => void;
}) {
  const lang = useLang();
  const t = useT().esim.shop;
  const regional = pkg.covered_country_codes.length > 1;
  const net =
    pkg.networks?.find((n) => n.countryCode === country.toUpperCase()) ?? pkg.networks?.[0] ?? null;
  const operators = net?.operators.map((o) => `${o.name} ${o.networkType}`).join(", ");
  const details = [
    pkg.activation_type === "OnFirstConnection"
      ? t.activationOnFirstConnection
      : pkg.activation_type === "OnInstallation"
        ? t.activationOnInstallation
        : null,
    pkg.unused_validity_days
      ? t.unusedValidity.replace("{days}", count(lang, pkg.unused_validity_days, UNITS.day))
      : null,
    pkg.data_allowance_type === "PerDay" && pkg.fup_policy
      ? t.fup.replace("{speed}", pkg.fup_policy)
      : null,
    operators ? t.networks.replace("{list}", operators) : pkg.network_types,
    pkg.receives_sms ? t.receivesSms : null,
  ].filter((d): d is string => !!d);

  return (
    <article className="flex h-full flex-col rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]">
      <h3 className="text-[20px] font-bold leading-snug text-foreground">
        {packageTitle(lang, t.perDay, pkg)}
      </h3>
      <p className="mt-1 text-[14px] text-muted-foreground">
        {destinationName(lang, pkg.destination_code)}
        {regional
          ? ` · ${t.coversCountries.replace("{count}", countriesCount(lang, pkg.covered_country_codes.length))}`
          : ""}
      </p>
      {details.length ? (
        <ul className="mt-4 flex flex-col gap-2 text-[14px] text-foreground">
          {details.map((d) => (
            <li key={d} className="flex gap-2">
              <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden />
              {d}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-auto flex items-center justify-between gap-4 pt-5">
        <span className="text-[24px] font-bold text-foreground">{formatUsd(pkg.price_usd)}</span>
        <button
          type="button"
          onClick={onBuy}
          className="inline-flex h-11 items-center justify-center rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {t.buy}
        </button>
      </div>
    </article>
  );
}

function BuyDialog({ pkg, onClose }: { pkg: EsimPackage | null; onClose: () => void }) {
  const lang = useLang();
  const dict = useT();
  const t = dict.esim.shop;
  const { user } = useAuth();
  const href = useRouterState({ select: (s) => s.location.href });
  const navigate = useNavigate();
  const create = useCreateEsimOrder();

  const order = () => {
    if (!pkg) return;
    create.mutate(pkg.id, {
      onSuccess: (id) => {
        onClose();
        void navigate({ to: accountPath(lang, "esim"), search: { id } });
      },
      onError: (e) => toast.error(esimErrorText(lang, e, dict.common.genericError)),
    });
  };

  return (
    <Dialog open={!!pkg} onOpenChange={(open) => (open ? null : onClose())}>
      <DialogContent className="max-w-[440px] rounded-[16px]">
        {!user ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-[20px] leading-snug">{t.guestTitle}</DialogTitle>
              <DialogDescription className="text-[15px]">{t.guestText}</DialogDescription>
            </DialogHeader>
            <div className="mt-2 flex flex-col gap-3">
              <Link
                to={routeTo(lang, "/login")}
                search={{ redirect: href }}
                className={primaryButton}
              >
                {t.login}
              </Link>
              <Link
                to={routeTo(lang, "/register")}
                search={{ redirect: href }}
                className={secondaryButton}
              >
                {t.register}
              </Link>
            </div>
          </>
        ) : pkg ? (
          <>
            <DialogHeader>
              <DialogTitle className="text-[20px] leading-snug">{t.confirmTitle}</DialogTitle>
              <DialogDescription className="text-[15px]">
                {destinationName(lang, pkg.destination_code)} · {packageTitle(lang, t.perDay, pkg)}
              </DialogDescription>
            </DialogHeader>
            <div className="flex items-baseline justify-between border-y border-border py-4">
              <span className="text-[15px] text-muted-foreground">{t.total}</span>
              <span className="text-[24px] font-bold text-foreground">
                {formatUsd(pkg.price_usd)}
              </span>
            </div>
            <p className="text-[14px] text-muted-foreground">{t.confirmNote}</p>
            <p className="text-[14px] text-muted-foreground">{t.compat}</p>
            <div className="mt-2 flex flex-col gap-3">
              <button
                type="button"
                onClick={order}
                disabled={create.isPending}
                className={primaryButton}
              >
                {t.confirm}
              </button>
              <button type="button" onClick={onClose} className={cn(secondaryButton)}>
                {t.cancel}
              </button>
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
