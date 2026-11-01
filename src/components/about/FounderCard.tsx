import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { MemberLinks } from "@/components/about/TeamRow";
import { useT } from "@/i18n";
import type { AboutPageData } from "@/lib/about";
import { cn } from "@/lib/utils";

/**
 * The founder: photo, role, a quote, and «Вся история» opening the full
 * story in place (a disclosure, not a modal). Nothing without a founder.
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
    <section className="container-page section-y">
      <div className="grid gap-6 rounded-[20px] border border-border bg-card p-5 shadow-[var(--shadow-card)] md:grid-cols-[240px_minmax(0,1fr)] md:gap-10 md:p-8">
        <div className="flex gap-4 md:flex-col">
          {m.photo ? (
            <img
              src={m.photo}
              alt={m.name}
              width={240}
              height={240}
              loading="lazy"
              decoding="async"
              className="h-24 w-24 shrink-0 rounded-[16px] object-cover md:h-60 md:w-60 md:rounded-[20px]"
            />
          ) : null}
          <div className="min-w-0">
            <p className="text-[13px] font-semibold uppercase tracking-wide text-primary">
              {t.title}
            </p>
            <p className="mt-1 text-[20px] font-bold leading-tight text-foreground">{m.name}</p>
            {m.role ? <p className="mt-1 text-[14px] text-muted-foreground">{m.role}</p> : null}
            <MemberLinks member={m} className="mt-3" />
          </div>
        </div>
        <div className="min-w-0">
          {founder.quote ? (
            <blockquote className="border-l-4 border-primary pl-4 text-[18px] font-semibold leading-snug text-foreground md:text-[22px]">
              «{founder.quote}»
            </blockquote>
          ) : null}
          {paragraphs.length > 0 ? (
            <>
              <div
                id="founder-story"
                className={cn(
                  "mt-5 flex flex-col gap-3 text-[16px] leading-relaxed text-foreground",
                  {
                    hidden: !open,
                  },
                )}
              >
                {paragraphs.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
              <button
                type="button"
                aria-expanded={open}
                aria-controls="founder-story"
                onClick={() => setOpen((v) => !v)}
                className="mt-4 inline-flex min-h-11 items-center gap-1.5 text-[15px] font-semibold text-primary hover:underline"
              >
                {open ? t.readLess : t.readMore}
                <ChevronDown className={cn("h-4 w-4 transition-transform", open && "rotate-180")} />
              </button>
            </>
          ) : null}
        </div>
      </div>
    </section>
  );
}
