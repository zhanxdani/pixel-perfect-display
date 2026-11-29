import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { PageError } from "@/components/PageError";
import { PageLoader } from "@/components/RamLoader";
import { watchForNewBuild } from "@/lib/staleBuild";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient();
  // A tab from before the last deploy: reload instead of a broken page.
  watchForNewBuild();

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
