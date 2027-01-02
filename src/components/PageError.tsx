import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";

import { PageLoader } from "@/components/RamLoader";
import { routeTo, useLang, useT } from "@/i18n";
import { reportError } from "@/lib/errorReport";
import { isReloading, isStaleBuildError, reloadForNewBuild } from "@/lib/staleBuild";

/** A reload that has not come by then did not work: the error is shown after all. */
const RELOAD_WAIT_MS = 10_000;

/**
 * A page that failed to load or draw: the site's own error page in the page's
 * language, for the root and — as the router's defaultErrorComponent
 * (src/router.tsx) — for every page (without it a page's error showed the
 * router's English «Something went wrong!»). The error goes to the error log
 * (docs/errors.md).
 */
export function PageError({ error, reset }: { error: unknown; reset: () => void }) {
  console.error(error);
  const router = useRouter();
  const lang = useLang();
  const t = useT();
  const text = t.common.pageError;
  // The page's code is gone after a deploy: the new version loads on a reload.
  const stale = isStaleBuildError(error);
  // On the server effects do not run: the page drawn with this error is reported here.
  if (typeof window === "undefined") reportError(error);
  // The new version is on its way: the page's loader, not the error for a moment.
  const [reloading, setReloading] = useState(() => stale && isReloading());
  useEffect(() => {
    // The error log (docs/errors.md); offline and the like are left out there.
    // Offline it is not a new build: the reload would only show the browser's «no network».
    if (!stale || window.navigator.onLine === false) return reportError(error);
    if (isReloading()) return;
    if (reloadForNewBuild()) setReloading(true);
    // Just taken anew, and the file still does not come: the site lacks it.
    else reportError(error, { lasting: true });
  }, [error, stale]);
  useEffect(() => {
    if (!reloading) return;
    const late = setTimeout(() => setReloading(false), RELOAD_WAIT_MS);
    return () => clearTimeout(late);
  }, [reloading]);

  if (reloading) return <PageLoader />;

  return (
    <div className="container-page flex min-h-[70vh] flex-col justify-center py-24">
      <h1 className="h2-display text-foreground">{text.title}</h1>
      <p className="mt-4 max-w-lg text-[17px] text-muted-foreground">{text.text}</p>
      <div className="mt-10 flex flex-wrap gap-3">
        <button
          onClick={() => {
            if (stale) {
              window.location.reload();
              return;
            }
            router.invalidate();
            reset();
          }}
          className="inline-flex h-12 items-center justify-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {text.reload}
        </button>
        <a
          href={routeTo(lang, "/")}
          className="inline-flex h-12 items-center justify-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
        >
          {t.common.backHome}
        </a>
      </div>
    </div>
  );
}
