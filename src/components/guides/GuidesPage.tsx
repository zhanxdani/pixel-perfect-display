import { ChevronDown } from "lucide-react";
import { useEffect, useState } from "react";
import { GuideBody } from "@/components/guides/GuideBody";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { NotFoundPage } from "@/components/NotFoundPage";
import { useT, type SiteLang } from "@/i18n";
import { GUIDE_CATEGORIES, useGuides, type Guide } from "@/lib/hikeGuides";
import { useFlag } from "@/lib/siteFlags";

/**
 * «В походе» (docs/hike-guides.md): /guides, /en/guides, /ky/guides — the
 * articles of the app's tab on the site, by category, each opening in place
 * (/guides#slug opens that one). Behind the rollout flag «hike_guides».
 */
export function GuidesPage({ lang, initial }: { lang: SiteLang; initial: Guide[] | null }) {
  const t = useT().guides;
  const on = useFlag("hike_guides");
  const guides = useGuides(lang, initial, on);
  const rows = guides.data ?? [];
  // The article the address names, opened once the page is in the browser.
  const [fromHash, setFromHash] = useState<string | null>(null);
  useEffect(() => {
    try {
      setFromHash(decodeURIComponent(window.location.hash.slice(1)) || null);
    } catch {
      // An address cut in the middle of a letter (#%E0): the articles, none opened.
    }
  }, []);

  if (!on) return <NotFoundPage />;
  const categories = GUIDE_CATEGORIES.filter((c) => rows.some((r) => r.category === c));

  return (
    <section className="container-page section-y">
      <h1 className="h1-display max-w-3xl text-foreground">{t.title}</h1>
      <p className="mt-4 max-w-2xl text-[18px] text-muted-foreground">{t.lead}</p>

      <div className="mt-10 flex max-w-3xl flex-col gap-12">
        {guides.isPending && !initial ? (
          <LoadingBlock />
        ) : guides.isError && rows.length === 0 ? (
          <ErrorBlock onRetry={() => void guides.refetch()} />
        ) : rows.length === 0 ? (
          <p className="text-[17px] text-muted-foreground">{t.empty}</p>
        ) : (
          categories.map((category) => (
            <section key={category} aria-labelledby={`guides-${category}`}>
              <h2 id={`guides-${category}`} className="h2-display text-foreground">
                {t.categories[category]}
              </h2>
              <ul className="mt-5 flex flex-col gap-3">
                {rows
                  .filter((r) => r.category === category)
                  .map((g) => (
                    <li key={g.id} id={g.slug} className="scroll-mt-28">
                      <GuideArticle guide={g} lang={lang} open={fromHash === g.slug} />
                    </li>
                  ))}
              </ul>
            </section>
          ))
        )}
      </div>
    </section>
  );
}

/** One article: the title and the summary; the text opens under them. */
export function GuideArticle({
  guide: g,
  lang,
  open,
}: {
  guide: Pick<Guide, "title" | "summary" | "body" | "lang" | "cover_url" | "reviewed_by">;
  /** The page's language. */
  lang: SiteLang;
  open?: boolean;
}) {
  const t = useT().guides;
  return (
    <details
      open={open}
      className="group rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)]"
      data-testid="guide-article"
    >
      <summary className="flex cursor-pointer list-none items-start justify-between gap-4 p-4 md:p-5 [&::-webkit-details-marker]:hidden">
        <span lang={g.lang === lang ? undefined : g.lang}>
          <span className="block text-[19px] font-bold leading-snug text-foreground">
            {g.title}
          </span>
          {g.summary ? (
            <span className="mt-1 block text-[15px] text-muted-foreground">{g.summary}</span>
          ) : null}
        </span>
        <ChevronDown
          className="mt-1 h-5 w-5 shrink-0 text-muted-foreground transition-transform duration-150 group-open:rotate-180"
          aria-hidden
        />
      </summary>
      <div className="flex flex-col gap-4 border-t border-border p-4 md:p-5">
        {g.lang !== lang ? <p className="text-[14px] text-muted-foreground">{t.original}</p> : null}
        {g.cover_url ? (
          <img
            src={g.cover_url}
            alt=""
            loading="lazy"
            decoding="async"
            className="aspect-[16/9] w-full rounded-[12px] object-cover"
          />
        ) : null}
        <GuideBody
          blocks={g.body}
          warningLabel={t.warning}
          lang={g.lang === lang ? undefined : g.lang}
        />
        {g.reviewed_by ? (
          <p className="text-[14px] text-muted-foreground">
            {t.reviewedBy.replace("{name}", g.reviewed_by)}
          </p>
        ) : null}
      </div>
    </details>
  );
}
