import { QueryClient } from "@tanstack/react-query";
import { createRouter } from "@tanstack/react-router";
import { PageLoader } from "@/components/RamLoader";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  const queryClient = new QueryClient();

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
    // A page that takes long: the logo's horns grow (docs/living-home.md, «Загрузка»).
    defaultPendingComponent: PageLoader,
    defaultPendingMs: 700,
  });

  return router;
};
