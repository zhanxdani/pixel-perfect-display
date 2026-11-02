import { ChevronDown, Quote } from "lucide-react";
import { useState } from "react";
import { MemberLinks } from "@/components/about/TeamRow";
import { useT } from "@/i18n";
import type { AboutPageData } from "@/lib/about";
import { cn } from "@/lib/utils";

/**
 * The founder: a tinted card with the photo (a «Основатель» badge on it),
 * the quote, the name and role, and «Вся история» opening the full story
 * in place (a disclosure, not a modal). Nothing without a founder.
 */
export function FounderCard({ founder }: { founder: NonNullable<AboutPageData["founder"]> }) {
  const t = useT().about.founder;
  const [open, setOpen] = useState(false);
  const m = founder.member;
  const paragraphs = (founder.story ?? "")
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
  return (
    <section className="container-page pt-8 md:pt-12">
      <div className="grid overflow-hidden rounded-[24px] bg-secondary md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="relative aspect-[4/3] bg-primary/15 md:aspect-auto md:min-h-[360px]">
          {m.photo ? (
            <img
              src={m.photo}
              alt={m.name}
              width={800}
              height={800}
              loading="lazy"
              decoding="async"
              className="absolute inset-0 h-full w-full object-cover"
            />
          ) : null}
          <span className="absolute left-4 top-4 rounded-full bg-card/90 px-3 py-1 text-[13px] font-semibold text-foreground backdrop-blur-sm">
            {t.title}
          </span>
        </div>
        <div className="flex flex-col p-5 md:p-8">
          {founder.quote ? (
            <blockquote className="flex gap-2 text-[19px] font-bold leading-snug text-foreground md:text-[24px]">
              <Quote className="mt-1 h-5 w-5 shrink-0 fill-primary text-primary" aria-hidden />
              <span>{founder.quote}</span>
            </blockquote>
          ) : null}
          <div className="mt-4 flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[17px] font-bold text-foreground">{m.name}</p>
              {m.role ? <p className="text-[14px] text-primary">{m.role}</p> : null}
            </div>
            {paragraphs.length > 0 ? (
              <button
                type="button"
                aria-expanded={open}
                aria-controls="founder-story"
                onClick={() => setOpen((v) => !v)}
                className="inline-flex min-h-11 items-center gap-1 text-[15px] font-semibold text-primary hover:underline"
              >
                {open ? t.readLess : t.readMore}
                <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
              </button>
            ) : null}
          </div>
          <MemberLinks member={m} className="-ml-2 mt-1" />
          {paragraphs.length > 0 ? (
            <div
              id="founder-story"
              className={cn(
                "mt-4 flex flex-col gap-3 text-[16px] leading-relaxed text-foreground",
                {
                  hidden: !open,
                },
              )}
            >
              {paragraphs.map((p, i) => (
                <p key={i}>{p}</p>
              ))}
            </div>
          ) : null}
        </div>
      </div>
    </section>
  );
}
