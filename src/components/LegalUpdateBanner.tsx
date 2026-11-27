import { Link } from "@tanstack/react-router";
import { CalendarClock, X } from "lucide-react";
import { useEffect, useState } from "react";
import { formatDate, routeTo, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import {
  NEXT_EDITION,
  legalBannerDue,
  nextEditionDate,
  nextEditionInForce,
} from "@/lib/legalEdition";

const seenKey = (uid: string) => `tourricon:legal-seen:${NEXT_EDITION}:${uid}`;

/**
 * «С 5 декабря обновятся Политика и Соглашение…» (docs/chat-safety.md, «Новая
 * редакция»): for a signed-in person, before the next edition comes into force
 * and two weeks after, until «Понятно» (remembered in this browser).
 * «Что меняется» opens the policy, where the additions are marked.
 */
export function LegalUpdateBanner() {
  const { user } = useAuth();
  const lang = useLang();
  const t = useT().legal.next.banner;
  // Hidden until the browser has read «seen»: no flash on pages drawn on the server.
  const [seen, setSeen] = useState(true);
  const uid = user?.id ?? null;

  useEffect(() => {
    if (!uid) return;
    try {
      setSeen(localStorage.getItem(seenKey(uid)) !== null);
    } catch {
      setSeen(false);
    }
  }, [uid]);

  if (!uid || seen || !legalBannerDue()) return null;
  const date = formatDate(lang, nextEditionDate(), {
    day: "numeric",
    month: "long",
    timeZone: "Asia/Bishkek",
  });
  const dismiss = () => {
    try {
      localStorage.setItem(seenKey(uid), new Date().toISOString());
    } catch {
      // Private mode: hidden for this visit only.
    }
    setSeen(true);
  };

  return (
    <div
      role="region"
      aria-label={t.more}
      data-testid="legal-banner"
      className="border-b border-primary/20 bg-secondary"
    >
      <div className="container-page flex items-start gap-3 py-2 text-[14px] leading-snug text-foreground sm:items-center">
        <CalendarClock className="mt-0.5 h-4 w-4 shrink-0 text-primary sm:mt-0" aria-hidden />
        <p className="min-w-0 flex-1">
          {(nextEditionInForce() ? t.now : t.soon).replace("{date}", date)}{" "}
          <Link
            to={routeTo(lang, "/privacy")}
            onClick={dismiss}
            className="font-semibold text-primary hover:underline"
          >
            {t.more}
          </Link>
        </p>
        <button
          type="button"
          onClick={dismiss}
          className="inline-flex h-8 shrink-0 items-center gap-1 rounded-full px-3 text-[13px] font-semibold text-primary hover:bg-card"
        >
          <span className="hidden sm:inline">{t.ok}</span>
          <X className="h-4 w-4 sm:hidden" aria-label={t.ok} />
        </button>
      </div>
    </div>
  );
}
