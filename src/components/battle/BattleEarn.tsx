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
 * «Как заработать опыт» (spec 8.4): the current rules of get_xp_catalog,
 * read only when opened — the page itself stays one read.
 */
export function BattleEarn() {
  const lang = useLang();
  const t = useT().battle.earn;
  const [open, setOpen] = useState(false);
  const id = useId();
  const q = useQuery({
    queryKey: ["xp-catalog"],
    queryFn: fetchXpCatalog,
    enabled: open,
    staleTime: 300_000,
  });

  const texts = t.rules as Record<string, string | undefined>;
  const earn = (q.data?.rules ?? []).filter((r) => r.kind === "earn" && texts[r.code]);
  const claims = (q.data?.rules ?? []).filter((r) => r.kind === "claim");
  const amounts = claims.map((r) => r.amount);

  return (
    <>
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        className={cn(secondaryBtn, "group")}
        data-testid="battle-earn"
      >
        {t.title}
        <ChevronDown
          aria-hidden
          className="h-4 w-4 transition-transform group-aria-expanded:rotate-180"
        />
      </button>
      {open && (
        <div id={id} className="basis-full pt-2">
          {q.isPending ? (
            <p className="text-[14px] text-muted-foreground">{t.loading}</p>
          ) : q.isError || !q.data ? (
            <p className="text-[14px] text-muted-foreground">{t.failed}</p>
          ) : (
            <ul className="flex flex-col divide-y divide-border" data-testid="battle-earn-list">
              {earn.map((r) => (
                <li key={r.code} className="flex items-baseline justify-between gap-3 py-2">
                  <span className="text-[15px] text-foreground">{ruleText(texts[r.code]!, r)}</span>
                  <span className="shrink-0 text-[15px] font-bold tabular-nums text-primary">
                    +{formatNumberIn(lang, r.amount)}
                  </span>
                </li>
              ))}
              {amounts.length > 0 && (
                <li className="flex items-baseline justify-between gap-3 py-2">
                  <span className="text-[15px] text-foreground">{t.claims}</span>
                  <span className="shrink-0 text-[15px] font-bold tabular-nums text-primary">
                    {put(
                      put(t.claimsRange, "min", formatNumberIn(lang, Math.min(...amounts))),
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
    </>
  );
}
