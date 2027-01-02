import { useRouterState } from "@tanstack/react-router";
import { Check, ChevronDown, Globe } from "lucide-react";
import type { MouseEvent } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  hasTranslatedPage,
  isRussianOnly,
  localePath,
  rememberLang,
  loadDictionary,
  SITE_LANGS,
  stripLang,
  useDictionary,
  useLang,
  type SiteLang,
} from "@/i18n";
import { hasCabinetLang, setCabinetLang, useCabinetLang } from "@/i18n/cabinet";
import { useAuth } from "@/lib/auth";
import {
  CURRENCIES,
  CURRENCY_SIGNS,
  pickCurrency,
  useCurrency,
  type Currency,
} from "@/lib/currency";
import { loadOptional } from "@/lib/staleBuild";
import { untypedSupabase } from "@/lib/tours";
import { cn } from "@/lib/utils";

const LABELS: Record<SiteLang, { short: string; name: string }> = {
  ru: { short: "RU", name: "Русский" },
  en: { short: "EN", name: "English" },
  ky: { short: "KG", name: "Кыргызча" },
};

/**
 * The globe in the header: it shows the page's language and currency
 * («RU · сом», «EN · $») and opens the three languages and the six
 * currencies (src/lib/currency.ts: a price in som gets «≈ 9 850 ₸» beside
 * it; the pick is remembered in a cookie, the page does not reload). Each leads to the same page in that language,
 * with its query string and anchor. Every public page and the traveller's
 * cabinet exist in all of them; a page that does not (an unknown address)
 * leads to that language's home page. Not shown in the Russian-only parts of
 * the tour operator's cabinet and in the admin panel; on the cabinet's tour
 * editor and profile it switches the page in place (src/i18n/cabinet.ts). The
 * choice is remembered (a cookie, for addresses without a language);
 * signed-in people also get it saved as their site language
 * (profiles.preferred_language).
 */
/**
 * The same page in another language (href) and the click that remembers the
 * choice first (go): the globe's menu and «Язык» in «Настройки» use both.
 */
export function useLanguageLinks() {
  const { user } = useAuth();
  const location = useRouterState({ select: (s) => s.location });
  const path = stripLang(location.pathname);
  const search = location.searchStr ?? "";
  const hash = location.hash ? `#${location.hash}` : "";

  const href = (target: SiteLang) => {
    if (target === "ru") return `${path}${search}${hash}`;
    return hasTranslatedPage(path)
      ? `${localePath(target, path)}${search}${hash}`
      : localePath(target, "/");
  };

  // The choice is remembered before the page changes (docs/i18n.md, «Запомненный
  // язык»): Russian too, or the remembered language would take the person back.
  // Signed in: also saved to the profile first (a full page load would cancel
  // the request), but never waited for longer than a moment.
  const go = (e: MouseEvent<HTMLAnchorElement>, target: SiteLang) => {
    rememberLang(target);
    if (!user || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    const to = e.currentTarget.href;
    const save = untypedSupabase.rpc("set_preferred_language", { p_lang: target });
    const timeout = new Promise((resolve) => setTimeout(resolve, 1500));
    void Promise.race([save, timeout]).finally(() => window.location.assign(to));
  };

  return { path, href, go };
}

/** «RU», «EN», «KG» and each language named in itself. */
export const LANGUAGE_LABELS = LABELS;

export function LanguageSwitch({
  inverted = false,
  className,
}: {
  inverted?: boolean;
  className?: string;
}) {
  const pageLang = useLang();
  const cabinetLang = useCabinetLang();
  const { user } = useAuth();
  const { path, href, go } = useLanguageLinks();
  // The tour editor and the profile of the tour operator's cabinet (src/i18n/cabinet.ts):
  // one address for every language, so the choice changes the page in place.
  const inCabinet = hasCabinetLang(path);
  const lang = inCabinet ? cabinetLang : pageLang;
  // One dictionary, not both: the cabinet's language is Russian on every other
  // page, and asking for its texts would load them for everyone.
  const t = useDictionary(lang);
  const currency = useCurrency();

  if (isRussianOnly(path) && !inCabinet) return null;

  const switchCabinet = (target: SiteLang) => {
    setCabinetLang(target);
    if (user) void untypedSupabase.rpc("set_preferred_language", { p_lang: target });
  };

  // The texts of the languages to pick from, so that the choice changes the page
  // at once; one that does not come is asked for again by the choice itself.
  const prepare = (open: boolean) => {
    if (!open) return;
    for (const l of SITE_LANGS) void loadOptional(() => loadDictionary(l)).catch(() => null);
  };

  const sign = (c: Currency) => (c === "KGS" ? t.currency.som : CURRENCY_SIGNS[c]);
  const label =
    "px-2.5 pb-1 pt-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground";

  return (
    <DropdownMenu modal={false} onOpenChange={prepare}>
      <DropdownMenuTrigger
        aria-label={
          inCabinet
            ? `${t.nav.language}: ${LABELS[lang].name}`
            : `${t.nav.language}: ${LABELS[lang].name}. ${t.currency.label}: ${t.currency.names[currency]}`
        }
        title={inCabinet ? t.nav.language : `${t.nav.language} · ${t.currency.label}`}
        data-testid="lang-currency"
        className={cn(
          // Phones: no chevron and less air (below 360 px no globe either), so
          // «RU · сом» leaves the logo in the middle.
          "inline-flex h-10 items-center gap-1 rounded-[12px] px-2 text-[14px] font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 md:gap-1.5 md:px-2.5",
          inverted
            ? "text-primary-foreground hover:bg-primary-foreground/15 focus-visible:outline-primary-foreground data-[state=open]:bg-primary-foreground/15"
            : "text-foreground hover:bg-secondary focus-visible:outline-primary data-[state=open]:bg-secondary",
          className,
        )}
      >
        <Globe
          className={cn("h-[18px] w-[18px]", !inCabinet && "max-[359px]:hidden")}
          strokeWidth={1.75}
        />
        <span className="whitespace-nowrap">
          {LABELS[lang].short}
          {inCabinet ? null : (
            <span data-testid="currency-sign" data-currency={currency}>
              <span className="opacity-60"> · </span>
              {sign(currency)}
            </span>
          )}
        </span>
        <ChevronDown className={cn("h-3.5 w-3.5 opacity-70", !inCabinet && "max-md:hidden")} />
      </DropdownMenuTrigger>
      <DropdownMenuContent
        align="end"
        className={cn("rounded-[12px] p-1.5", inCabinet ? "w-44" : "w-72")}
      >
        {inCabinet ? null : (
          <DropdownMenuLabel className={label}>{t.nav.language}</DropdownMenuLabel>
        )}
        {SITE_LANGS.map((target) =>
          target === lang ? (
            <DropdownMenuItem
              key={target}
              aria-current="true"
              className="flex items-center justify-between rounded-[8px] px-2.5 py-2 text-[15px] font-semibold text-primary"
            >
              {LABELS[target].name}
              <Check className="h-4 w-4" />
            </DropdownMenuItem>
          ) : inCabinet ? (
            <DropdownMenuItem
              key={target}
              lang={target}
              onSelect={() => switchCabinet(target)}
              className="flex items-center rounded-[8px] px-2.5 py-2 text-[15px] text-foreground"
            >
              {LABELS[target].name}
            </DropdownMenuItem>
          ) : (
            <DropdownMenuItem key={target} asChild>
              {/* A plain link: the other language is another page (and another HTML lang). */}
              <a
                href={href(target)}
                hrefLang={target}
                lang={target}
                onClick={(e) => go(e, target)}
                className="flex items-center rounded-[8px] px-2.5 py-2 text-[15px] text-foreground"
              >
                {LABELS[target].name}
              </a>
            </DropdownMenuItem>
          ),
        )}
        {inCabinet ? null : (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel className={label}>{t.currency.label}</DropdownMenuLabel>
            {CURRENCIES.map((c) => (
              <DropdownMenuItem
                key={c}
                role="menuitemradio"
                aria-checked={c === currency}
                data-testid={`currency-${c}`}
                onSelect={() => pickCurrency(c)}
                className={cn(
                  "flex items-center gap-2.5 rounded-[8px] px-2.5 py-2 text-[15px]",
                  c === currency ? "font-semibold text-primary" : "text-foreground",
                )}
              >
                <span className="w-8 shrink-0 text-center text-[14px] font-semibold text-muted-foreground">
                  {sign(c)}
                </span>
                <span className="min-w-0 flex-1">{t.currency.names[c]}</span>
                {c === currency ? <Check className="h-4 w-4 shrink-0" /> : null}
              </DropdownMenuItem>
            ))}
            <p className="px-2.5 pb-1.5 pt-1 text-[12px] leading-snug text-muted-foreground">
              {t.currency.note}
            </p>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
