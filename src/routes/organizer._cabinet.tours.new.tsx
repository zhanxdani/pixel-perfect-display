import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { dictionary } from "@/i18n";
import { useEffect } from "react";
import { TourEditor } from "@/components/tours/TourEditor";
import { isProfileComplete, useAuth } from "@/lib/auth";
import { noindex } from "@/lib/seo";

export const Route = createFileRoute("/organizer/_cabinet/tours/new")({
  head: () => ({
    meta: [{ title: `${dictionary("ru").tourEditor.newTitle} — Tourricon` }, noindex()],
  }),
  component: NewTour,
});

/** A new tour needs a complete profile first (docs/telegram.md): name, nickname, photo. */
function NewTour() {
  const { profile } = useAuth();
  const navigate = useNavigate();
  const incomplete = !!profile && !isProfileComplete(profile);
  useEffect(() => {
    if (incomplete) {
      void navigate({
        to: "/account/complete",
        search: { next: "/organizer/tours/new" },
        replace: true,
      });
    }
  }, [incomplete, navigate]);
  if (incomplete) return null;
  return <TourEditor tour={null} />;
}
