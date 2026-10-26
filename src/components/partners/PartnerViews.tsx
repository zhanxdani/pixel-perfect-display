import type { UseQueryResult } from "@tanstack/react-query";
import { Link } from "@tanstack/react-router";
import { ArrowLeft, Globe, Instagram, Send } from "lucide-react";
import { ErrorBlock } from "@/components/LoadingBlock";
import { ListSkeleton } from "@/components/Skeletons";
import { routeTo, useLang, useT, type Dict } from "@/i18n";
import { partnerDescription, partnerLinkLabel, type Partner } from "@/lib/partners";

/* The partner pages (docs/partners.md): /partners and /partners/:slug in every site language. */

function PartnerLinks({ partner: p, t }: { partner: Partner; t: Dict }) {
  const links = [
    { kind: "website" as const, url: p.website_url, label: t.partners.website, Icon: Globe },
    {
      kind: "instagram" as const,
      url: p.instagram_url,
      label: t.partners.instagram,
      Icon: Instagram,
    },
    { kind: "telegram" as const, url: p.telegram_url, label: t.partners.telegram, Icon: Send },
  ].filter((l): l is typeof l & { url: string } => !!l.url);
  if (links.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-2" aria-label={t.partners.links}>
      {links.map(({ kind, url, label, Icon }) => (
        <li key={kind}>
          <a
            href={url}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex h-11 items-center gap-2 rounded-[12px] border border-border bg-card px-4 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:border-primary/40 hover:text-primary"
          >
            <Icon className="h-4 w-4 shrink-0" aria-hidden />
            <span className="sr-only">{label}: </span>
            {partnerLinkLabel(kind, url)}
          </a>
        </li>
      ))}
    </ul>
  );
}

function Logo({ partner: p, t, className }: { partner: Partner; t: Dict; className: string }) {
  return (
    <span
      className={`flex shrink-0 items-center justify-center rounded-[16px] border border-border bg-background p-3 ${className}`}
    >
      <img
        src={p.logo_url}
        alt={t.partners.logoAlt.replace("{name}", p.name)}
        className="max-h-full max-w-full object-contain"
      />
    </span>
  );
}

/** /partners: every shown partner with the description and the links. */
export function PartnersPageView({ partners }: { partners: UseQueryResult<Partner[]> }) {
  const lang = useLang();
  const t = useT();

  return (
    <div className="container-page py-10 md:py-14">
      <h1 className="h2-display text-foreground">{t.partners.pageTitle}</h1>
      <p className="mt-3 max-w-2xl text-[17px] text-muted-foreground">{t.partners.pageLead}</p>

      {partners.isPending ? (
        <ListSkeleton count={3} className="mt-8" />
      ) : partners.isError ? (
        <div className="mt-8">
          <ErrorBlock onRetry={() => void partners.refetch()} />
        </div>
      ) : partners.data.length === 0 ? (
        <p className="mt-10 text-[17px] text-muted-foreground">{t.partners.empty}</p>
      ) : (
        <ul className="mt-8 grid gap-4 md:grid-cols-2">
          {partners.data.map((p) => {
            const description = partnerDescription(p, lang);
            return (
              <li
                key={p.id}
                className="flex flex-col gap-4 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] md:p-6"
              >
                <div className="flex items-center gap-4">
                  <Logo partner={p} t={t} className="h-20 w-40" />
                  <h2 className="min-w-0 text-[20px] font-bold leading-tight text-foreground">
                    <Link
                      to={routeTo(lang, "/partners/$slug")}
                      params={{ slug: p.slug }}
                      className="hover:text-primary"
                    >
                      {p.name}
                    </Link>
                  </h2>
                </div>
                {description ? (
                  <p className="line-clamp-4 whitespace-pre-line text-[15px] text-muted-foreground">
                    {description}
                  </p>
                ) : null}
                <div className="mt-auto flex flex-wrap items-center gap-2">
                  <PartnerLinks partner={p} t={t} />
                  <Link
                    to={routeTo(lang, "/partners/$slug")}
                    params={{ slug: p.slug }}
                    className="inline-flex h-11 items-center px-2 text-[15px] font-semibold text-primary hover:underline"
                  >
                    {t.partners.more}
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** /partners/:slug: one partner — logo, description in the page's language, links. */
export function PartnerPageView({ partner }: { partner: UseQueryResult<Partner | null> }) {
  const lang = useLang();
  const t = useT();

  const back = (
    <Link
      to={routeTo(lang, "/partners")}
      className="inline-flex min-h-10 items-center gap-1.5 text-[15px] font-semibold text-primary hover:underline"
    >
      <ArrowLeft className="h-4 w-4" />
      {t.partners.back}
    </Link>
  );

  if (partner.isPending) {
    return (
      <div className="container-page section-y">
        <ListSkeleton count={1} />
      </div>
    );
  }
  if (partner.isError) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void partner.refetch()} />
      </div>
    );
  }
  if (!partner.data) {
    return (
      <div className="container-page section-y">
        <h1 className="h2-display text-foreground">{t.partners.notFound}</h1>
        <p className="mt-4 text-[17px] text-muted-foreground">{t.partners.notFoundText}</p>
        <div className="mt-6">{back}</div>
      </div>
    );
  }

  const p = partner.data;
  const description = partnerDescription(p, lang);
  return (
    <div className="container-page py-8 md:py-12">
      {back}
      <article className="mt-4 flex flex-col gap-6 rounded-[16px] border border-border bg-card p-6 shadow-[var(--shadow-card)] md:flex-row md:items-start md:gap-8 md:p-8">
        <Logo partner={p} t={t} className="h-32 w-full md:h-40 md:w-56" />
        <div className="flex min-w-0 flex-col gap-4">
          <h1 className="h2-display text-foreground">{p.name}</h1>
          {description ? (
            <p className="whitespace-pre-line text-[17px] leading-relaxed text-foreground">
              {description}
            </p>
          ) : null}
          <PartnerLinks partner={p} t={t} />
        </div>
      </article>
    </div>
  );
}
