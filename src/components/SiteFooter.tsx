import { Link } from "@tanstack/react-router";
import { Logo } from "@/components/Logo";
import { useLang, useT, type Dict, type SiteLang } from "@/i18n";

// Every link in the page's language.
const footerColumns = (t: Dict, lang: SiteLang) =>
  [
    {
      title: t.footer.forTourists,
      links: [
        { to: lang === "en" ? "/en/tours" : "/tours", label: t.footer.links.tours },
        { to: lang === "en" ? "/en/tours" : "/tours", label: t.footer.links.destinations },
        { to: lang === "en" ? "/en/contests" : "/contests", label: t.footer.links.contests },
        { to: lang === "en" ? "/en/about" : "/about", label: t.footer.links.how },
      ],
    },
    {
      title: t.footer.forOrganizers,
      links: [
        {
          to: lang === "en" ? "/en/for-organizers" : "/for-organizers",
          label: t.footer.links.publish,
        },
        {
          to: lang === "en" ? "/en/for-organizers" : "/for-organizers",
          label: t.footer.links.pricing,
        },
        {
          to: lang === "en" ? "/en/register" : "/register",
          label: t.nav.register,
          search: { role: "organizer" },
        },
      ],
    },
    {
      title: t.footer.about,
      links: [
        { to: lang === "en" ? "/en/about" : "/about", label: t.footer.links.aboutUs },
        {
          to: lang === "en" ? "/en/about" : "/about",
          label: t.footer.links.contacts,
          hash: "contacts",
        },
      ],
    },
  ] as const;

export function SiteFooter() {
  const lang = useLang();
  const t = useT();
  const columns = footerColumns(t, lang);
  return (
    <footer className="border-t border-border bg-card">
      <div className="container-page py-16 md:py-20">
        <div className="grid gap-12 md:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,1fr))]">
          <div className="min-w-0">
            <Logo />
            <p className="mt-4 max-w-xs text-[15px] text-muted-foreground">{t.brand.tagline}</p>
          </div>
          {columns.map((column) => (
            <div key={column.title} className="min-w-0">
              <h3 className="text-[15px] font-semibold text-foreground">{column.title}</h3>
              <ul className="mt-3 flex flex-col">
                {column.links.map((link) => (
                  <li key={link.label}>
                    <Link
                      to={link.to}
                      {...("hash" in link ? { hash: link.hash } : {})}
                      {...("search" in link ? { search: link.search } : {})}
                      className="inline-flex min-h-10 items-center text-[15px] text-muted-foreground transition-colors duration-150 hover:text-primary"
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="mt-14 flex flex-col gap-4 border-t border-border pt-8 text-[14px] text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>{t.footer.copyright}</p>
          <div className="flex flex-wrap gap-x-6">
            <Link
              to={lang === "en" ? "/en/terms" : "/terms"}
              className="inline-flex min-h-10 items-center transition-colors duration-150 hover:text-primary"
            >
              {t.footer.terms}
            </Link>
            <Link
              to={lang === "en" ? "/en/privacy" : "/privacy"}
              className="inline-flex min-h-10 items-center transition-colors duration-150 hover:text-primary"
            >
              {t.footer.privacy}
            </Link>
          </div>
        </div>
      </div>
    </footer>
  );
}
