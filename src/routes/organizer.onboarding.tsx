import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { toast } from "sonner";
import { ErrorBlock, LoadingBlock } from "@/components/LoadingBlock";
import { OrganizerProfileForm } from "@/components/organizer/OrganizerProfileForm";
import { TelegramConnectCard } from "@/components/telegram/TelegramConnectCard";
import ru from "@/i18n/ru";
import { useCabinetT } from "@/i18n/cabinet";
import { useMyOrganizer } from "@/lib/organizer";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/organizer/onboarding")({
  head: () => ({
    meta: [{ title: `${ru.cabinet.organizer.onboarding.title} — Tourricon` }, noindex()],
  }),
  component: OnboardingPage,
});

function OnboardingPage() {
  const t = useCabinetT().cabinet.organizer.onboarding;
  const navigate = useNavigate();
  const organizer = useMyOrganizer();

  // Already onboarded — go to the cabinet.
  useEffect(() => {
    if (organizer.data) void navigate({ to: "/organizer", replace: true });
  }, [organizer.data, navigate]);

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
          ) : organizer.data ? null : (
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
