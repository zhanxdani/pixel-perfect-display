import { useEffect, useRef } from "react";
import { EmailConfirmBanner } from "@/components/auth/EmailConfirmBanner";
import { LegalUpdateBanner } from "@/components/LegalUpdateBanner";

/**
 * The strips at the top of the fixed header: «confirm your email» and «the
 * policy changes» (docs/chat-safety.md). Publishes their height as
 * --banner-h, so the page below the fixed header is offset by it; none — 0.
 */
export function HeaderBanners() {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const update = () => {
      if (el.offsetHeight > 0) root.style.setProperty("--banner-h", `${el.offsetHeight}px`);
      else root.style.removeProperty("--banner-h");
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--banner-h");
    };
  }, []);

  return (
    <div ref={ref} className="bg-card text-foreground empty:hidden">
      <EmailConfirmBanner />
      <LegalUpdateBanner />
    </div>
  );
}
