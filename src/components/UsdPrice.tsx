import { useT } from "@/i18n";
import { usdApprox, useUsdRate } from "@/lib/rates";
import { cn } from "@/lib/utils";

/**
 * «≈ $29» next to a price in som — the English site only (src/lib/rates.ts).
 * `long`: «≈ $250 at today's National Bank rate» (the tour page).
 */
export function UsdPrice({
  som,
  long = false,
  className,
}: {
  som: number;
  long?: boolean;
  className?: string;
}) {
  const t = useT().rates;
  const rate = useUsdRate();
  if (!rate || som <= 0) return null;
  const usd = String(usdApprox(som, rate));
  return (
    <span className={cn("text-muted-foreground", className)} data-testid="usd-price">
      {(long ? t.long : t.short).replace("{usd}", usd)}
    </span>
  );
}
