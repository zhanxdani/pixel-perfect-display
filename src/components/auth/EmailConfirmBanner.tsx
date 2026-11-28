import { ResendConfirmationButton } from "@/components/auth/ResendConfirmationButton";
import { useT } from "@/i18n";
import { useAuth } from "@/lib/auth";

/**
 * Thin strip at the top of the fixed header while the signed-in user's email
 * is unconfirmed. It sits in HeaderBanners, which publishes the strips'
 * height as --banner-h.
 */
export function EmailConfirmBanner() {
  const { user } = useAuth();
  const dict = useT();
  if (!user || user.email_confirmed_at || !user.email) return null;
  return (
    <div className="border-b border-warning/30 bg-warning/10">
      <div className="container-page flex min-h-9 flex-wrap items-center justify-center gap-x-3 gap-y-1 py-1.5 text-center text-[14px]">
        <span className="font-medium">{dict.auth.banner.text}</span>
        <ResendConfirmationButton
          email={user.email}
          label={dict.auth.banner.resend}
          sentLabel={dict.auth.banner.sent}
        />
      </div>
    </div>
  );
}
