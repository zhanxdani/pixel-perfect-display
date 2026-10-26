import { useRouterState } from "@tanstack/react-router";
import type { MouseEvent } from "react";
import {
  hasTranslatedPage,
  isRussianOnly,
  localePath,
  SITE_LANGS,
  stripLang,
  useLang,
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
 * RU / EN / KG: the same page in another language, with its query string and
 * anchor. Every public page and the traveller's cabinet exist in all of them;
 * a page that does not (an unknown address) leads to that language's home page.
 * Not shown in the Russian-only tour operator's cabinet and admin panel.
 * Signed-in people get the choice saved as their site language
 * (profiles.preferred_language).
 */
export function LanguageSwitch({
  inverted = false,
  className,
}: {
  inverted?: boolean;
  className?: string;
}) {
  const lang = useLang();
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

  // Signed in: save the choice first (a full page load would cancel the request),
  // but never wait for it longer than a moment.
  const go = (e: MouseEvent<HTMLAnchorElement>, target: SiteLang) => {
    if (!user || e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
    e.preventDefault();
    const to = e.currentTarget.href;
    const save = untypedSupabase.rpc("set_preferred_language", { p_lang: target });
    const timeout = new Promise((resolve) => setTimeout(resolve, 1500));
    void Promise.race([save, timeout]).finally(() => window.location.assign(to));
  };

  if (isRussianOnly(path)) return null;

  return (
    <div className={cn("flex items-center gap-1 text-[14px] font-semibold", className)}>
      {SITE_LANGS.map((target) =>
        target === lang ? (
          <span
            key={target}
            aria-current="true"
            title={LABELS[target].name}
            className={cn(
              "rounded-[8px] px-2 py-1",
              inverted
                ? "bg-primary-foreground/15 text-primary-foreground"
                : "bg-secondary text-primary",
            )}
          >
            {LABELS[target].short}
          </span>
        ) : (
          // A plain link: the other language is another page (and another HTML lang).
          <a
            key={target}
            href={href(target)}
            hrefLang={target}
            lang={target}
            onClick={(e) => go(e, target)}
            aria-label={LABELS[target].name}
            className={cn(
              "rounded-[8px] px-2 py-1 transition-colors duration-150",
              inverted
                ? "text-primary-foreground/80 hover:text-primary-foreground"
                : "text-muted-foreground hover:text-primary",
            )}
          >
            {LABELS[target].short}
          </a>
        ),
      )}
    </div>
  );
}
