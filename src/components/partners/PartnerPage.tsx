import { Link } from "@tanstack/react-router";
import { PartnerPicture } from "@/components/partners/PartnerPicture";
import { ArrowLeft } from "lucide-react";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { PartnerLinks } from "@/components/partners/PartnerLinks";
import { routeTo, useLang, useT } from "@/i18n";
import { partnerDescription, usePartner, type Partner } from "@/lib/partners";
import { keepWords } from "@/lib/typography";

/**
 * /partners/$slug in every language: the logo, the description in the page's
 * language (Russian when there is no translation) and the partner's links.
 */
export function PartnerPage({
  slug,
  initial,
}: {
  slug: string;
  initial?: Partner | null | undefined;
}) {
  const lang = useLang();
  const t = useT().partners;
  const partner = usePartner(slug, initial);

  const back = (
    <Link
      to={routeTo(lang, "/partners")}
      className="inline-flex min-h-10 items-center gap-1.5 text-[15px] font-semibold text-primary hover:underline"
    >
      <ArrowLeft className="h-4 w-4" />
      {t.back}
    </Link>
  );

  if (partner.isPending) return <LoadingBlock />;
  if (partner.isError) {
    return (
      <div className="container-page section-y">
        <ErrorBlock onRetry={() => void partner.refetch()} />
      </div>
    );
  }
  const p = partner.data;
  if (!p) {
    return (
      <section className="container-page section-y">
        {back}
        <h1 className="h2-display mt-6 text-foreground">{t.notFound}</h1>
        <p className="mt-3 max-w-xl text-[17px] text-muted-foreground">{t.notFoundText}</p>
      </section>
    );
  }

  const description = partnerDescription(p, lang);
  return (
    <section className="container-page section-y">
      {back}
      <div className="mt-6 grid gap-8 md:grid-cols-[280px_minmax(0,1fr)] md:gap-12">
        <div className="relative flex aspect-[2/1] items-center justify-center overflow-hidden rounded-[20px] border border-border bg-card shadow-[var(--shadow-card)]">
          <PartnerPicture
            src={p.logo_url}
            alt={t.logoAlt.replace("{name}", p.name)}
            name={p.name}
            lazy={false}
            logoClassName="p-8"
          />
        </div>
        <div className="min-w-0">
          <h1 className="h1-display text-foreground">{keepWords(p.name)}</h1>
          {description ? (
            <p
              lang={description === p.description_ru && lang !== "ru" ? "ru" : undefined}
              className="mt-5 max-w-2xl whitespace-pre-line text-[18px] leading-relaxed text-foreground"
            >
              {description}
            </p>
          ) : null}
          <PartnerLinks partner={p} className="mt-8" />
        </div>
      </div>
    </section>
  );
}
