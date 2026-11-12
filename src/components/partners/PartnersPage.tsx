import { Link } from "@tanstack/react-router";
import { PartnerPicture } from "@/components/partners/PartnerPicture";
import { ArrowRight } from "lucide-react";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { BecomePartnerArt } from "@/components/partners/BecomePartnerCard";
import { PartnerLinks } from "@/components/partners/PartnerLinks";
import { routeTo, useLang, useT } from "@/i18n";
import { partnerDescription, usePartners, type Partner } from "@/lib/partners";

/**
 * /partners, /en/partners, /ky/partners: every shown partner as a card, and
 * «Станьте партнёром» last (docs/partners.md, «Стать партнёром»).
 */
export function PartnersPage({ initial }: { initial?: Partner[] | null | undefined }) {
  const t = useT().partners;
  const partners = usePartners(initial);

  return (
    <section className="container-page section-y">
      <h1 className="h1-display max-w-3xl text-foreground">{t.pageTitle}</h1>
      <p className="mt-4 max-w-2xl text-[18px] text-muted-foreground">{t.pageSubtitle}</p>
      <div className="mt-10">
        {partners.isPending ? (
          <LoadingBlock />
        ) : partners.isError ? (
          <ErrorBlock onRetry={() => void partners.refetch()} />
        ) : (
          <>
            {partners.data.length === 0 ? (
              <p className="mb-8 text-[17px] text-muted-foreground">{t.empty}</p>
            ) : null}
            <ul className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
              {partners.data.map((p) => (
                <li key={p.id}>
                  <PartnerCard partner={p} />
                </li>
              ))}
              <li>
                <BecomePartnerCard />
              </li>
            </ul>
          </>
        )}
      </div>
    </section>
  );
}

function PartnerCard({ partner: p }: { partner: Partner }) {
  const lang = useLang();
  const t = useT().partners;
  const description = partnerDescription(p, lang);
  return (
    <article className="flex h-full flex-col rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)]">
      <Link
        to={routeTo(lang, "/partners/$slug")}
        params={{ slug: p.slug }}
        tabIndex={-1}
        aria-hidden
        className="relative flex aspect-[2/1] items-center justify-center overflow-hidden rounded-[12px] border border-border bg-background"
      >
        <PartnerPicture src={p.logo_url} alt={p.name} name={p.name} logoClassName="p-5" />
      </Link>
      <h2 className="mt-5 text-[19px] font-bold leading-snug text-foreground">
        <Link
          to={routeTo(lang, "/partners/$slug")}
          params={{ slug: p.slug }}
          className="hover:text-primary"
        >
          {p.name}
        </Link>
      </h2>
      {description ? (
        <p className="mt-2 line-clamp-4 whitespace-pre-line text-[15px] text-muted-foreground">
          {description}
        </p>
      ) : null}
      <PartnerLinks partner={p} size="sm" className="mt-4" />
      <Link
        to={routeTo(lang, "/partners/$slug")}
        params={{ slug: p.slug }}
        className="mt-auto inline-flex min-h-10 items-center gap-1.5 self-start pt-4 text-[15px] font-semibold text-primary hover:underline"
      >
        {t.more}
        <ArrowRight className="h-4 w-4" />
        <span className="sr-only">: {p.name}</span>
      </Link>
    </article>
  );
}

function BecomePartnerCard() {
  const lang = useLang();
  const t = useT().partners.become;
  return (
    <article className="flex h-full flex-col rounded-[16px] border border-primary/40 bg-card p-5 shadow-[var(--shadow-card)]">
      <Link
        to={routeTo(lang, "/partnership")}
        tabIndex={-1}
        aria-hidden
        className="relative flex aspect-[2/1] overflow-hidden rounded-[12px] border border-border"
      >
        <BecomePartnerArt />
      </Link>
      <h2 className="mt-5 text-[19px] font-bold leading-snug text-foreground">
        <Link to={routeTo(lang, "/partnership")} className="hover:text-primary">
          {t.cardLabel}
        </Link>
      </h2>
      <p className="mt-2 line-clamp-4 text-[15px] text-muted-foreground">{t.lead}</p>
      <Link
        to={routeTo(lang, "/partnership")}
        className="mt-auto inline-flex min-h-10 items-center gap-1.5 self-start pt-4 text-[15px] font-semibold text-primary hover:underline"
      >
        {t.toForm}
        <ArrowRight className="h-4 w-4" />
      </Link>
    </article>
  );
}
