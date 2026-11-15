import { useRouterState } from "@tanstack/react-router";
import { Check, ChevronDown, Globe } from "lucide-react";
import type { MouseEvent } from "react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  hasTranslatedPage,
  isRussianOnly,
  localePath,
  rememberLang,
  SITE_LANGS,
  stripLang,
  useLang,
  useT,
  type SiteLang,
} from "@/i18n";
import { useAuth } from "@/lib/auth";
import { untypedSupabase } from "@/lib/tours";
import { cn } from "@/lib/utils";

const LABELS: Record<SiteLang, { short: string; name: string }> = {
  ru: { short: "RU", name: "Русский" },
  en: { short: "EN", name: "English" },
  ky: { short: "KG", name: "Кыргызча" },
};

/**
 * The globe in the header: it shows the page's language (RU / EN / KG) and
 * opens the three languages. Each leads to the same page in that language,
 * with its query string and anchor. Every public page and the traveller's
 * cabinet exist in all of them; a page that does not (an unknown address)
 * leads to that language's home page. Not shown in the Russian-only tour
 * operator's cabinet and admin panel. The choice is remembered (a cookie, for
 * addresses without a language); signed-in people also get it saved as their
 * site language (profiles.preferred_language).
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
  const lang = useLang();
  const t = useT();
  const { path, href, go } = useLanguageLinks();

  if (isRussianOnly(path)) return null;

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger
        aria-label={`${t.nav.language}: ${LABELS[lang].name}`}
        title={t.nav.language}
        className={cn(
          "inline-flex h-10 items-center gap-1.5 rounded-[12px] px-2.5 text-[14px] font-semibold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2",
          inverted
            ? "text-primary-foreground hover:bg-primary-foreground/15 focus-visible:outline-primary-foreground data-[state=open]:bg-primary-foreground/15"
            : "text-foreground hover:bg-secondary focus-visible:outline-primary data-[state=open]:bg-secondary",
          className,
        )}
      >
        <Globe className="h-[18px] w-[18px]" strokeWidth={1.75} />
        <span>{LABELS[lang].short}</span>
        <ChevronDown className="h-3.5 w-3.5 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-44 rounded-[12px] p-1.5">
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
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
