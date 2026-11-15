import { createIsomorphicFn } from "@tanstack/react-start";
import { getRequestHeader } from "@tanstack/react-start/server";
import { langFromCookie, type SiteLang } from "@/i18n";

/**
 * The remembered language (docs/i18n.md, «Запомненный язык»): the request's
 * cookie on the server, the browser's in the browser.
 */
export const rememberedLang = createIsomorphicFn()
  .server((): SiteLang | null => langFromCookie(getRequestHeader("cookie")))
  .client((): SiteLang | null => {
    try {
      return langFromCookie(document.cookie);
    } catch {
      return null;
    }
  });
