import { Link } from "@tanstack/react-router";
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "@/components/ui/breadcrumb";
import { routeTo, useLang, useT } from "@/i18n";

/**
 * «Главная → Туры → this page» on the tour and organizer pages: the same
 * trail as their BreadcrumbList (trail() in src/lib/pageSeo.ts, docs/seo.md).
 */
export function PageBreadcrumbs({ current }: { current: string }) {
  const lang = useLang();
  const t = useT();
  const link = "inline-flex min-h-8 items-center hover:underline";
  return (
    <Breadcrumb aria-label={t.seo.breadcrumbsLabel} className="mb-5">
      <BreadcrumbList className="text-[14px]">
        <BreadcrumbItem>
          <BreadcrumbLink asChild>
            <Link to={routeTo(lang, "/")} className={link}>
              {t.seo.home}
            </Link>
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem>
          <BreadcrumbLink asChild>
            <Link to={routeTo(lang, "/tours")} className={link}>
              {t.nav.tours}
            </Link>
          </BreadcrumbLink>
        </BreadcrumbItem>
        <BreadcrumbSeparator />
        <BreadcrumbItem className="min-w-0">
          <BreadcrumbPage className="truncate">{current}</BreadcrumbPage>
        </BreadcrumbItem>
      </BreadcrumbList>
    </Breadcrumb>
  );
}
