import { Link } from "@tanstack/react-router";
import { ArrowRight, Mail, Trash2 } from "lucide-react";
import { accountPath } from "@/components/account/paths";
import { routeTo, useLang, useT } from "@/i18n";
import { useHotelsOn } from "@/lib/hotelsCategory";

/** The address people write to when they cannot sign in (privacy policy, section 13). */
const SUPPORT_EMAIL = "support@tourricon.com";

/**
 * «Удаление аккаунта» (/delete-account, docs/android-app.md): how to delete
 * the account on the site or in the app, what to do without access, what
 * goes and what is kept (privacy policy, section 8). Google Play asks for
 * such a page («Delete account URL»): it opens without signing in.
 */
export function DeleteAccountPage() {
  const lang = useLang();
  const t = useT().deleteAccount;
  const hotelsOn = useHotelsOn();
  const [before, after] = t.noAccess.split("{email}");
  const kept = hotelsOn ? [...t.kept.slice(0, 1), t.keptHotels, ...t.kept.slice(1)] : t.kept;
  return (
    <div className="container-page py-10 md:py-16">
      <div className="mx-auto flex max-w-[760px] flex-col gap-8">
        <header>
          <h1 className="h1-display text-foreground">{t.title}</h1>
          <p className="mt-4 text-[17px] text-muted-foreground">{t.lead}</p>
        </header>

        <section
          aria-labelledby="delete-steps"
          className="rounded-[16px] border border-border bg-card p-6 shadow-[var(--shadow-card)]"
        >
          <h2 id="delete-steps" className="h3-display flex items-center gap-2 text-foreground">
            <Trash2 className="h-5 w-5 text-destructive" aria-hidden />
            {t.stepsTitle}
          </h2>
          <ol className="mt-5 flex flex-col gap-4">
            {t.steps.map((step, i) => (
              <li key={step} className="flex gap-3 text-[16px] text-foreground">
                <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary text-[14px] font-bold text-primary">
                  {i + 1}
                </span>
                <span className="pt-0.5">{step}</span>
              </li>
            ))}
          </ol>
          <p className="mt-5 text-[15px] text-muted-foreground">{t.organizer}</p>
          {hotelsOn ? <p className="mt-3 text-[15px] text-muted-foreground">{t.hotels}</p> : null}
          <Link
            to={accountPath(lang, "profile")}
            hash="delete-account"
            className="mt-6 inline-flex h-12 items-center justify-center gap-2 rounded-[12px] bg-primary px-5 text-[15px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
          >
            {t.go}
            <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        </section>

        <section aria-labelledby="delete-no-access">
          <h2 id="delete-no-access" className="h3-display text-foreground">
            {t.noAccessTitle}
          </h2>
          <p className="mt-3 text-[16px] text-foreground">
            {before}
            <a
              href={`mailto:${SUPPORT_EMAIL}`}
              className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
            >
              <Mail className="h-4 w-4" aria-hidden />
              {SUPPORT_EMAIL}
            </a>
            {after}
          </p>
        </section>

        <div className="grid gap-6 md:grid-cols-2">
          <ListSection id="delete-gone" title={t.deletedTitle} items={t.deleted} />
          <ListSection id="delete-kept" title={t.keptTitle} items={kept} />
        </div>

        <Link
          to={routeTo(lang, "/privacy")}
          hash="section-8"
          className="self-start text-[15px] font-semibold text-primary hover:underline"
        >
          {t.more}
        </Link>
      </div>
    </div>
  );
}

function ListSection({
  id,
  title,
  items,
}: {
  id: string;
  title: string;
  items: readonly string[];
}) {
  return (
    <section aria-labelledby={id}>
      <h2 id={id} className="h3-display text-foreground">
        {title}
      </h2>
      <ul className="mt-3 flex list-disc flex-col gap-2 pl-5 text-[15px] text-foreground marker:text-muted-foreground">
        {items.map((item) => (
          <li key={item}>{item}</li>
        ))}
      </ul>
    </section>
  );
}
