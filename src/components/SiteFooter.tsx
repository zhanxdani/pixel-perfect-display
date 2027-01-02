import { Link } from "@tanstack/react-router";
import { AgentsCredit } from "@/components/agents/AgentsCredit";
import { Logo } from "@/components/Logo";
import { useHotelsOn } from "@/lib/hotelsCategory";
import { SHOP_ON } from "@/lib/shop";
import { useFlag, useSiteFlags, type SiteFlags } from "@/lib/siteFlags";
import { routeTo, useLang, useT, type Dict, type SiteLang } from "@/i18n";

// Every link in the page's language.
const footerColumns = (
  t: Dict,
  lang: SiteLang,
  flags: SiteFlags,
  { guides, hotels, app, game }: { guides: boolean; hotels: boolean; app: boolean; game: boolean },
) =>
  [
    {
      title: t.footer.forTourists,
      links: [
        { to: routeTo(lang, "/tours"), label: t.footer.links.tours },
        // «Всё для туристов» (docs/shop.md), once the section is switched on and
        // while an administrator does not keep it hidden.
        ...(SHOP_ON && flags.shop
          ? [{ to: routeTo(lang, "/shop"), label: t.footer.links.gear }]
          : []),
        // «Отели» (docs/hotels-plan.md), once its flag is on for the visitor.
        ...(hotels ? [{ to: routeTo(lang, "/hotels"), label: t.hotels.guest.title }] : []),
        { to: routeTo(lang, "/"), label: t.footer.links.destinations, hash: "destinations" },
        { to: routeTo(lang, "/contests"), label: t.footer.links.contests },
        { to: routeTo(lang, "/about"), label: t.footer.links.how, hash: "how" },
        { to: routeTo(lang, "/tutorials"), label: t.footer.links.tutorials },
        // «В походе» (docs/hike-guides.md), once its flag is on for the visitor.
        ...(guides ? [{ to: routeTo(lang, "/guides"), label: t.footer.links.guides }] : []),
        // «Галоп по джайлоо» (docs/game.md), once its flag is on for the visitor.
        ...(game ? [{ to: routeTo(lang, "/game"), label: t.footer.links.game }] : []),
        // The Android app (docs/android-app.md), once its flag is on for the visitor.
        ...(app ? [{ to: routeTo(lang, "/app"), label: t.footer.links.androidApp }] : []),
      ],
    },
    {
      title: t.footer.forOrganizers,
      links: [
        {
          to: routeTo(lang, "/for-organizers"),
          label: t.footer.links.publish,
        },
        {
          to: routeTo(lang, "/for-organizers"),
          label: t.footer.links.pricing,
          hash: "faq",
        },
        {
          to: routeTo(lang, "/register"),
          label: t.nav.register,
          search: { role: "organizer" },
        },
      ],
    },
    {
      title: t.footer.about,
      links: [
        { to: routeTo(lang, "/about"), label: t.footer.links.aboutUs },
        { to: routeTo(lang, "/partners"), label: t.footer.links.partners },
        { to: routeTo(lang, "/partnership"), label: t.footer.links.becomePartner },
        // «Инвесторам»: an administrator hides and shows it (/admin/about → «Инвесторам»).
        ...(flags.investors_link
          ? [{ to: routeTo(lang, "/investors"), label: t.footer.links.investors }]
          : []),
        {
          to: routeTo(lang, "/about"),
          label: t.footer.links.contacts,
          hash: "contacts",
        },
      ],
    },
  ] as const;

export function SiteFooter() {
  const lang = useLang();
  const t = useT();
  const flags = useSiteFlags();
  const columns = footerColumns(t, lang, flags, {
    guides: useFlag("hike_guides"),
    hotels: useHotelsOn(),
    app: useFlag("android_app"),
    game: useFlag("game"),
  });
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
              <h2 className="text-[15px] font-semibold text-foreground">{column.title}</h2>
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
          <p>
            {t.footer.copyright}
            {/* An administrator can hide it (docs/agents-demo.md, «Выключатель»). */}
            {flags.agents_credit ? (
              <>
                {" "}
                <AgentsCredit />
              </>
            ) : null}
          </p>
          <div className="flex flex-wrap gap-x-6">
            <Link
              to={routeTo(lang, "/terms")}
              className="inline-flex min-h-10 items-center transition-colors duration-150 hover:text-primary"
            >
              {t.footer.terms}
            </Link>
            <Link
              to={routeTo(lang, "/privacy")}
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
