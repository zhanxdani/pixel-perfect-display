import { useQuery } from "@tanstack/react-query";
import { ChevronDown } from "lucide-react";
import { useId, useState } from "react";
import { secondaryBtn } from "@/components/social/ProfileActions";
import { put } from "@/components/xp/text";
import { formatNumberIn, useLang, useT } from "@/i18n";
import { cn } from "@/lib/utils";
import { fetchXpCatalog, type XpRule } from "@/lib/xp";

/** The amounts and limits a rule's text names: «от {min_days} дней». */
function ruleText(text: string, rule: XpRule): string {
  return Object.entries(rule.params).reduce(
    (acc, [k, v]) =>
      typeof v === "number" || typeof v === "string" ? put(acc, k, String(v)) : acc,
    text,
  );
}

/**
 * «Как заработать очки» (spec 8.4): the current rules of get_xp_catalog,
 * read only when opened — the page itself stays one read.
 */
export function BattleEarn() {
  const lang = useLang();
  const t = useT().battle;
  const [open, setOpen] = useState(false);
  const id = useId();
  const q = useQuery({
    queryKey: ["xp-catalog"],
    queryFn: fetchXpCatalog,
    enabled: open,
    staleTime: 300_000,
  });

  const texts = t.earn.rules as Record<string, string | undefined>;
  const earn = (q.data?.rules ?? []).filter((r) => r.kind === "earn" && texts[r.code]);
  const claims = (q.data?.rules ?? []).filter((r) => r.kind === "claim");
  const amounts = claims.map((r) => r.amount);
  const item =
    "flex items-start justify-between gap-3 rounded-[14px] border border-border bg-card p-4 shadow-[var(--shadow-card)]";
  const amount = "shrink-0 text-[17px] font-extrabold tabular-nums text-primary";

  return (
    <section id="battle-earn" className="scroll-mt-24" aria-labelledby="battle-earn-title">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <h2 id="battle-earn-title" className="text-[22px] font-bold text-foreground">
            {t.live.howTo}
          </h2>
          <p className="mt-1 max-w-[560px] text-[14px] text-muted-foreground">{t.live.howToLead}</p>
        </div>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen((v) => !v)}
          className={cn(secondaryBtn, "group shrink-0 self-start sm:self-auto")}
          data-testid="battle-earn"
        >
          {t.earn.title}
          <ChevronDown
            aria-hidden
            className="h-4 w-4 transition-transform group-aria-expanded:rotate-180"
          />
        </button>
      </div>
      {open && (
        <div id={id} className="pt-4">
          {q.isPending ? (
            <p className="text-[14px] text-muted-foreground">{t.earn.loading}</p>
          ) : q.isError || !q.data ? (
            <p className="text-[14px] text-muted-foreground">{t.earn.failed}</p>
          ) : (
            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3" data-testid="battle-earn-list">
              {earn.map((r) => (
                <li key={r.code} className={item}>
                  <span className="text-[15px] leading-snug text-foreground">
                    {ruleText(texts[r.code]!, r)}
                  </span>
                  <span className={amount}>+{formatNumberIn(lang, r.amount)}</span>
                </li>
              ))}
              {amounts.length > 0 && (
                <li className={item}>
                  <span className="text-[15px] leading-snug text-foreground">{t.earn.claims}</span>
                  <span className={amount}>
                    {put(
                      put(t.earn.claimsRange, "min", formatNumberIn(lang, Math.min(...amounts))),
                      "max",
                      formatNumberIn(lang, Math.max(...amounts)),
                    )}
                  </span>
                </li>
              )}
            </ul>
          )}
        </div>
      )}
    </section>
  );
}
