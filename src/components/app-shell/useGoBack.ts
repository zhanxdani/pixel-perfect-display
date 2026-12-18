import { useNavigate, useRouter, useRouterState } from "@tanstack/react-router";
import { useCallback } from "react";
import { TABS, activeTabIndex, tabTo } from "@/components/app-shell/tabs";
import { routeTo, stripLang, useLang } from "@/i18n";
import { shownMode, useAuth } from "@/lib/auth";
import { hasNativeTabs, iosAppBack } from "@/lib/iosApp";

/**
 * «Назад» of the app shell (docs/app-shell.md): back in the app, or — when
 * the page was opened directly — to the page's tab (a guest: to the home
 * page). The header's arrow and Telegram's own back button
 * (docs/telegram-mini-app.md) both do this. Inside the iOS app a page opened
 * as a screen of its own closes that screen instead.
 */
export function useGoBack() {
  const router = useRouter();
  const navigate = useNavigate();
  const lang = useLang();
  const { user, profile } = useAuth();
  const path = stripLang(useRouterState({ select: (s) => s.location.pathname }));
  return useCallback(() => {
    if (router.history.canGoBack()) return router.history.back();
    const toTab = () => {
      if (!user) return void navigate({ to: routeTo(lang, "/") });
      const tabs = TABS[shownMode(profile)];
      const tab = tabs[activeTabIndex(tabs, path)];
      void navigate({ to: tabTo(lang, tab?.path ?? "/") });
    };
    // Inside the iOS app the page may be a screen opened on top of a tab:
    // the app closes it (docs/ios-app.md). A tab's own page goes the usual way.
    if (hasNativeTabs()) return void iosAppBack().then((closed) => (closed ? undefined : toTab()));
    toTab();
  }, [router, navigate, lang, user, profile, path]);
}
