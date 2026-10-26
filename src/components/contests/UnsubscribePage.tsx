import { Link } from "@tanstack/react-router";
import { CircleCheck, CircleAlert, Loader2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Panel } from "@/components/contests/ContestBits";
import { useLang, useT } from "@/i18n";
import { unsubscribeContestNews } from "@/lib/contests";
import { accountPath } from "@/components/account/paths";

/**
 * The link from a contest news email. Opening it unsubscribes (one click);
 * the request runs in the browser, so link scanners that only fetch the page do not.
 */
export function UnsubscribePage({ token }: { token: string | undefined }) {
  const lang = useLang();
  const t = useT().contests.unsubscribe;
  const [state, setState] = useState<"loading" | "done" | "invalid">(token ? "loading" : "invalid");
  const started = useRef(false);

  useEffect(() => {
    if (!token || started.current) return;
    started.current = true;
    unsubscribeContestNews(token)
      .then((ok) => setState(ok ? "done" : "invalid"))
      .catch(() => setState("invalid"));
  }, [token]);

  return (
    <div className="container-page max-w-xl section-y">
      <h1 className="sr-only">{t.title}</h1>
      <Panel className="flex flex-col items-start gap-4 p-8">
        {state === "loading" ? (
          <p
            role="status"
            className="inline-flex items-center gap-2 text-[16px] text-muted-foreground"
          >
            <Loader2 className="h-5 w-5 animate-spin" />
            {t.loading}
          </p>
        ) : (
          <>
            <span
              className={
                state === "done"
                  ? "flex h-12 w-12 items-center justify-center rounded-full bg-success/12 text-success"
                  : "flex h-12 w-12 items-center justify-center rounded-full bg-warning/15 text-warning"
              }
            >
              {state === "done" ? (
                <CircleCheck className="h-6 w-6" />
              ) : (
                <CircleAlert className="h-6 w-6" />
              )}
            </span>
            <h2 className="h2-display text-foreground">{state === "done" ? t.done : t.invalid}</h2>
            <p className="text-[16px] text-muted-foreground">
              {state === "done" ? t.doneText : t.invalidText}
            </p>
            <div className="flex flex-wrap gap-3">
              <Link
                to={lang === "en" ? "/en/contests" : "/contests"}
                className="inline-flex h-11 items-center rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
              >
                {t.contests}
              </Link>
              <Link
                to={accountPath(lang, "profile")}
                className="inline-flex h-11 items-center rounded-[12px] border border-border bg-card px-5 text-[15px] font-semibold text-foreground transition-colors duration-150 hover:bg-secondary"
              >
                {t.profile}
              </Link>
            </div>
          </>
        )}
      </Panel>
    </div>
  );
}
