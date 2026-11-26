import { Link } from "@tanstack/react-router";
import { Backpack, EyeOff } from "lucide-react";
import type { ReactNode } from "react";
import { routeTo, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { useShopOpen } from "@/lib/shop";
import { LoaderSiteFlags, type SiteFlags } from "@/lib/siteFlags";
import { isStaff } from "@/lib/staff";

/**
 * The pages of «Всё для туристов» while an administrator keeps the section
 * hidden (docs/shop.md, «Скрыть раздел»): visitors see that it is closed for
 * now; the staff see the page as it is, under a note, to fix things there.
 * `open` is the loader's answer (the page is drawn on the server); in the
 * browser the switch is read again, so a click in the panel shows at once.
 */
export function ShopGate({
  open: initial,
  flags,
  children,
}: {
  open: boolean;
  /** The loader's switches: rent and the rest are known on the server too. */
  flags?: Partial<SiteFlags>;
  children: ReactNode;
}) {
  const open = useShopOpen(initial);
  const { profile } = useAuth();
  const t = useT().shop.closed;
  const page = <LoaderSiteFlags.Provider value={flags ?? {}}>{children}</LoaderSiteFlags.Provider>;
  if (open) return page;
  if (isStaff(profile)) {
    return (
      <>
        <div className="container-page pt-4" data-testid="shop-hidden-note">
          <p className="flex items-start gap-2.5 rounded-[12px] border border-warning/40 bg-warning/10 px-4 py-3 text-[14px] font-medium text-foreground">
            <EyeOff className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
            {t.staffNote}
          </p>
        </div>
        {page}
      </>
    );
  }
  return <ShopClosed />;
}

function ShopClosed() {
  const lang = useLang();
  const t = useT().shop.closed;
  return (
    <div className="container-page py-16 md:py-24" data-testid="shop-closed">
      <div className="mx-auto flex max-w-xl flex-col items-center text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-[16px] bg-secondary text-primary">
          <Backpack className="h-7 w-7" aria-hidden />
        </span>
        <h1 className="h2-display mt-5 text-foreground">{t.title}</h1>
        <p className="mt-3 text-[17px] text-muted-foreground">{t.text}</p>
        <Link
          to={routeTo(lang, "/tours")}
          className="mt-8 inline-flex h-12 items-center justify-center rounded-[12px] bg-primary px-6 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
        >
          {t.tours}
        </Link>
      </div>
    </div>
  );
}
