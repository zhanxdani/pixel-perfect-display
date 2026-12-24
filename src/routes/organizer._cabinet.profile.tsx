import { createFileRoute, Link } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { ExternalLink } from "lucide-react";
import { OrganizerProfileForm } from "@/components/organizer/OrganizerProfileForm";
import { OrganizerTranslationForm } from "@/components/organizer/OrganizerTranslationForm";
import { TelegramSection } from "@/components/account/TelegramSection";
import { WhatsAppSection } from "@/components/account/WhatsAppSection";
import { useCabinetT } from "@/i18n/cabinet";
import { useMyOrganizer } from "@/lib/organizer";
import { translationTargets } from "@/lib/translations";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/organizer/_cabinet/profile")({
  head: () => ({
    meta: [{ title: `${dictionary("ru").cabinet.organizer.profile.title} — Tourricon` }, noindex()],
  }),
  component: OrganizerProfilePage,
});

function OrganizerProfilePage() {
  const dict = useCabinetT();
  const t = dict.cabinet.organizer.profile;
  // The cabinet layout renders children only once the profile is loaded.
  const { data: organizer } = useMyOrganizer();
  if (!organizer) return null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 className="h2-display text-foreground">{t.title}</h1>
        <Link
          to="/organizers/$slug"
          params={{ slug: organizer.slug }}
          target="_blank"
          className="inline-flex min-h-10 items-center gap-2 text-[15px] font-semibold text-primary hover:underline"
        >
          {t.viewPublic}
          <ExternalLink className="h-4 w-4" />
        </Link>
      </div>
      <TelegramSection />
      <WhatsAppSection />
      <OrganizerProfileForm
        key={organizer.id}
        initial={organizer}
        submitLabel={dict.cabinet.organizer.form.save}
      />
      {translationTargets(organizer.original_language).map((lang) => (
        <OrganizerTranslationForm
          key={`${organizer.id}-${lang}`}
          organizer={organizer}
          lang={lang}
        />
      ))}
    </div>
  );
}
