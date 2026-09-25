import { createFileRoute } from "@tanstack/react-router";
import { CalendarClock, Hourglass, Star } from "lucide-react";
import { EmptyState } from "@/components/account/EmptyState";
import ru from "@/i18n/ru";
import { useAuth } from "@/lib/auth";

export const Route = createFileRoute("/account/")({
  component: AccountHome,
});

const t = ru.cabinet.account.home;

function AccountHome() {
  const { profile } = useAuth();
  const name = profile?.name?.trim();

  return (
    <div>
      <h1 className="h2-display text-foreground">
        {name ? t.greeting.replace("{name}", name) : t.greetingNoName}
      </h1>
      <p className="mt-3 text-[17px] text-muted-foreground">{t.subtitle}</p>

      <div className="mt-8 grid gap-5 lg:grid-cols-3">
        <EmptyState compact icon={CalendarClock} title={t.upcoming.title} text={t.upcoming.text} />
        <EmptyState compact icon={Hourglass} title={t.pending.title} text={t.pending.text} />
        <EmptyState
          compact
          icon={Star}
          title={t.awaitingReview.title}
          text={t.awaitingReview.text}
        />
      </div>
    </div>
  );
}
