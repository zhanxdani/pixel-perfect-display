import { Download, Mail, Send } from "lucide-react";
import { Eyebrow } from "@/components/about/Eyebrow";
import { useT } from "@/i18n";
import type { AboutPageData } from "@/lib/about";

/**
 * «Инвесторам» (only when the admin turned it on): a dark card with the
 * text, up to four metric tiles, «Запросить презентацию» (mailto with a
 * localized subject), «Написать основателю» and, when it is public, the deck.
 */
export function InvestorBlock({
  investor,
  founder,
}: {
  investor: NonNullable<AboutPageData["investor"]>;
  founder: AboutPageData["founder"];
}) {
  const t = useT().about.investors;
  const founderLink = founder?.member.telegram ?? founder?.member.linkedin ?? null;
  return (
    <section id="investors" className="container-page section-y scroll-mt-32">
      <div className="rounded-[24px] bg-foreground p-6 text-background md:p-10">
        <Eyebrow>{t.eyebrow}</Eyebrow>
        <h2 className="h2-display mt-2 text-background">{investor.title ?? t.title}</h2>
        <p className="mt-3 max-w-2xl text-[16px] leading-relaxed text-background/80">
          {investor.text ?? t.text}
        </p>
        {investor.metrics.length > 0 ? (
          <dl className="mt-6 grid grid-cols-2 gap-3 md:grid-cols-4">
            {investor.metrics.map((m) => (
              <div key={m.label} className="rounded-[14px] bg-background/10 p-4">
                <dd className="text-[26px] font-bold leading-none tabular-nums">{m.value}</dd>
                <dt className="mt-1.5 text-[13px] text-background/75">{m.label}</dt>
              </div>
            ))}
          </dl>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-3">
          <a
            href={`mailto:${investor.email}?subject=${encodeURIComponent(t.subject)}`}
            className="inline-flex h-12 items-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
          >
            <Mail className="h-4 w-4" />
            {t.requestDeck}
          </a>
          <a
            href={founderLink ?? `mailto:${investor.email}`}
            {...(founderLink ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            className="inline-flex h-12 items-center gap-2 rounded-[12px] border border-background/30 px-5 text-[15px] font-semibold text-background transition-colors duration-150 hover:bg-background/10"
          >
            <Send className="h-4 w-4" />
            {t.writeFounder}
          </a>
          {investor.deck ? (
            <a
              href={investor.deck}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex h-12 items-center gap-2 rounded-[12px] px-5 text-[15px] font-semibold text-background underline-offset-4 hover:underline"
            >
              <Download className="h-4 w-4" />
              {t.downloadDeck}
            </a>
          ) : null}
        </div>
      </div>
    </section>
  );
}
