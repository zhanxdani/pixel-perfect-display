import { Link } from "@tanstack/react-router";
import { ChevronRight } from "lucide-react";
import { accountPath } from "@/components/account/paths";
import { PersonAvatar } from "@/components/social/SocialBits";
import { count, routeTo, UNITS, useLang, useT } from "@/i18n";
import { useAuth } from "@/lib/auth";
import { coverClass, useSocialCounts, useTravellerProfile } from "@/lib/social";
import { cn } from "@/lib/utils";

/**
 * «Мой профиль путешественника» at the top of /account (docs/social.md): the
 * cover, the avatar, @username, the counters, a chevron to /u/<username>.
 * Without a username: pick one first. Nothing before the migration.
 */
export function MyProfileCard({ className }: { className?: string }) {
  const lang = useLang();
  const t = useT().social;
  const { profile } = useAuth();
  const counts = useSocialCounts().data;
  const username = counts?.username ?? profile?.username ?? null;
  const me = useTravellerProfile(username ?? "", lang, { enabled: !!counts }).data;
  if (!counts) return null;

  if (!username) {
    return (
      <Link
        to={accountPath(lang, "complete")}
        search={{ next: accountPath(lang, "home") }}
        className={cn(
          "flex items-center gap-4 rounded-[16px] border border-border bg-card p-5 shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)]",
          className,
        )}
      >
        <PersonAvatar person={profile} className="h-14 w-14" textClassName="text-[18px]" />
        <span className="min-w-0 flex-1">
          <span className="block text-[17px] font-bold text-foreground">{t.profile.my}</span>
          <span className="block text-[14px] text-muted-foreground">{t.account.noUsername}</span>
        </span>
        <ChevronRight className="h-5 w-5 shrink-0 text-muted-foreground" />
      </Link>
    );
  }

  const c = me?.counters ?? {};
  const facts = [
    typeof c.completed === "number" ? count(lang, c.completed, UNITS.tour) : null,
    typeof c.regions === "number" ? count(lang, c.regions, UNITS.area) : null,
    typeof c.friends === "number" ? count(lang, c.friends, UNITS.friend) : null,
  ].filter(Boolean);

  return (
    <Link
      to={routeTo(lang, "/u/$username")}
      params={{ username }}
      data-testid="my-profile-card"
      className={cn(
        "group block overflow-hidden rounded-[16px] border border-border bg-card shadow-[var(--shadow-card)] transition-shadow duration-150 hover:shadow-[var(--shadow-card-hover)]",
        className,
      )}
    >
      <div className={cn("h-14", coverClass(me?.user.cover))} aria-hidden />
      <div className="flex items-end gap-4 px-5 pb-4">
        <PersonAvatar
          person={me?.user ?? profile}
          className="-mt-7 h-16 w-16 border-4 border-card"
          textClassName="text-[20px]"
        />
        <span className="min-w-0 flex-1 pt-2">
          <span className="block text-[17px] font-bold text-foreground group-hover:text-primary">
            {t.profile.my}
          </span>
          <span className="block truncate text-[14px] text-muted-foreground">
            {[`@${username}`, ...facts].join(" · ")}
          </span>
        </span>
        <ChevronRight className="mb-1 h-5 w-5 shrink-0 text-muted-foreground" />
      </div>
    </Link>
  );
}
