import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { OrganizerProfileForm } from "@/components/organizer/OrganizerProfileForm";
import { TelegramConnectCard } from "@/components/telegram/TelegramConnectCard";
import { useCabinetT } from "@/i18n/cabinet";
import { useAuth } from "@/lib/auth";
import { useMyOrganizer } from "@/lib/organizer";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/organizer/onboarding")({
  head: () => ({
    meta: [
      { title: `${dictionary("ru").cabinet.organizer.onboarding.title} — Tourricon` },
      noindex(),
    ],
  }),
  component: OnboardingPage,
});

function OnboardingPage() {
  const t = useCabinetT().cabinet.organizer.onboarding;
  const navigate = useNavigate();
  const organizer = useMyOrganizer();

  const { profile, refreshProfile } = useAuth();
  // The cabinet's own test (RequireRole): the organizer id that came with the profile.
  const cabinetOpen = !!profile?.organizer_id;

  // Already onboarded — go to the cabinet. Only when the cabinet will let the
  // person in: it reads the organizer id with the profile, this page reads the
  // organizer's row, and when the first did not arrive (a lost request) each
  // page sent the person to the other, in a circle, until the browser stopped it.
  useEffect(() => {
    if (organizer.data && cabinetOpen) void navigate({ to: "/organizer", replace: true });
  }, [organizer.data, cabinetOpen, navigate]);

  // The row is there and the profile does not know: the profile is read again,
  // once by itself, then by «Повторить».
  const [profileStuck, setProfileStuck] = useState(false);
  const rereadOnce = useRef(false);
  useEffect(() => {
    if (!organizer.data || cabinetOpen || rereadOnce.current) return;
    rereadOnce.current = true;
    void refreshProfile().finally(() => setProfileStuck(true));
  }, [organizer.data, cabinetOpen, refreshProfile]);

  return (
    <div className="container-page py-10 md:py-16">
      <div className="mx-auto max-w-[720px]">
        <h1 className="h2-display text-foreground">{t.title}</h1>
        <p className="mt-5 rounded-[12px] bg-secondary px-4 py-3 text-[15px] text-foreground">
          {t.keepTourist}
        </p>
        <p className="mt-4 text-[17px] text-muted-foreground">{t.subtitle}</p>
        <div className="mt-8">
          <TelegramConnectCard returnTo="/organizer/onboarding" />
        </div>
        <div className="mt-6">
          {organizer.isPending ? (
            <LoadingBlock />
          ) : organizer.isError ? (
            <ErrorBlock onRetry={() => void organizer.refetch()} />
          ) : organizer.data ? (
            cabinetOpen ? null : profileStuck ? (
              <ErrorBlock onRetry={() => void refreshProfile()} />
            ) : (
              <LoadingBlock />
            )
          ) : (
            <OrganizerProfileForm
              initial={null}
              submitLabel={t.submit}
              onSaved={() => {
                toast.success(t.welcome);
                void navigate({ to: "/organizer", replace: true });
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
