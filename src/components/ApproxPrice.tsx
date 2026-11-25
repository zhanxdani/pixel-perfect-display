import { dictionary, useLang, type SiteLang } from "@/i18n";
import { useApprox } from "@/lib/currency";
import { cn } from "@/lib/utils";

/**
 * «≈ 9 850 ₸» next to a price in som, in the currency picked in the header
 * (src/lib/currency.ts); nothing while som alone is shown. `long`: «≈ 9 850 ₸
 * по курсу Нацбанка на сегодня» (the tour page). `lang`: the ram's chat
 * language, when it differs from the page's.
 */
export function ApproxPrice({
  som,
  long = false,
  lang,
  className,
}: {
  som: number;
  long?: boolean;
  lang?: SiteLang;
  className?: string;
}) {
  const pageLang = useLang();
  const approx = useApprox(lang)(som);
  if (!approx) return null;
  const t = dictionary(lang ?? pageLang).rates;
  return (
    <span
      className={cn("text-muted-foreground", !long && "whitespace-nowrap", className)}
      data-testid="approx-price"
    >
      {(long ? t.long : t.short).replace("{price}", approx)}
    </span>
  );
}
