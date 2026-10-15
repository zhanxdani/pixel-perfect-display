import { useRouterState } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import tile from "@/assets/ornament-tile.svg";
import { ORNAMENT_ENABLED } from "@/config/live";
import { usePageIdle } from "@/hooks/use-page-idle";
import { stripLang } from "@/i18n";

/**
 * The barely visible nomadic ornament behind public pages and the cabinets
 * (docs/living-home.md, «Орнамент»); not in /admin. Off with ORNAMENT_ENABLED
 * or prefers-reduced-transparency. It stands still with prefers-reduced-motion
 * and on weak devices (≤ 4 cores or ≤ 4 GB of memory), and waits for the page
 * to load before it moves; a hidden tab pauses it.
 */
export function OrnamentLayer() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const idle = usePageIdle();
  const [weak, setWeak] = useState(true);
  const [tabHidden, setTabHidden] = useState(false);

  useEffect(() => {
    const n = navigator as Navigator & { deviceMemory?: number };
    setWeak((n.hardwareConcurrency ?? 8) <= 4 || (n.deviceMemory ?? 8) <= 4);
    const onVisibility = () => setTabHidden(document.visibilityState === "hidden");
    onVisibility();
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  if (!ORNAMENT_ENABLED || /^\/admin(\/|$)/.test(stripLang(pathname))) return null;
  return (
    <div
      aria-hidden
      className="ornament"
      data-moving={idle && !weak ? true : undefined}
      data-paused={tabHidden || undefined}
      style={{ backgroundImage: `url(${tile})` }}
    />
  );
}
