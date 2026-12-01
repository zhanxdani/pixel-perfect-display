import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { PageError } from "@/components/PageError";
import { PageLoader } from "@/components/RamLoader";
import { startErrorReports } from "@/lib/errorReport";
import { watchForNewBuild } from "@/lib/staleBuild";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient();
  // A tab from before the last deploy: reload instead of a broken page.
  watchForNewBuild();
  // Uncaught errors and unhandled rejections to the error log (docs/errors.md).
  // Here and not in an effect of the root: React reports a page the browser
  // draws differently from the server (#418) right after hydration, before any
  // effect has run (health audit HA-0042).
  startErrorReports();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    // A new page opens at its remembered position at once: with the default the
    // reset inherits html { scroll-behavior: smooth } and glides for a second.
    scrollRestorationBehavior: "instant",
    defaultPreloadStaleTime: 0,
    // A page that takes long: the logo's horns grow (docs/living-home.md, «Загрузка»).
    defaultPendingComponent: PageLoader,
    defaultPendingMs: 700,
    // A page's error: the site's error page, reported to the error log (docs/errors.md).
    defaultErrorComponent: PageError,
  });

  return router;
};
