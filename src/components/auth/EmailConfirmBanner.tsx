import { useEffect, useRef } from "react";
import { ResendConfirmationButton } from "@/components/auth/ResendConfirmationButton";
import { useT } from "@/i18n";
import { useAuth } from "@/lib/auth";

/**
 * Thin strip shown at the top of the fixed header while the signed-in user's
 * email is unconfirmed. Publishes its height as --banner-h so page content
 * below the fixed header can be offset by it.
 */
export function EmailConfirmBanner() {
  const { user } = useAuth();
  if (!user || user.email_confirmed_at || !user.email) return null;
  return <Banner email={user.email} />;
}

function Banner({ email }: { email: string }) {
  const dict = useT();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const update = () => root.style.setProperty("--banner-h", `${el.offsetHeight}px`);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--banner-h");
    };
  }, []);

  return (
    <div ref={ref} className="bg-card text-foreground">
      <div className="border-b border-warning/30 bg-warning/10">
        <div className="container-page flex min-h-9 flex-wrap items-center justify-center gap-x-3 gap-y-1 py-1.5 text-center text-[14px]">
          <span className="font-medium">{dict.auth.banner.text}</span>
          <ResendConfirmationButton
            email={email}
            label={dict.auth.banner.resend}
            sentLabel={dict.auth.banner.sent}
          />
        </div>
      </div>
    </div>
  );
}
