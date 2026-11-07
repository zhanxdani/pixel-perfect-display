import { useRouterState } from "@tanstack/react-router";
import tile from "@/assets/ornament-tile.svg";
import { ORNAMENT_ENABLED } from "@/config/live";
import { stripLang } from "@/i18n";

/**
 * The barely visible nomadic ornament behind public pages and the cabinets
 * (docs/living-home.md, «Орнамент»); not in /admin. Off with ORNAMENT_ENABLED
 * or prefers-reduced-transparency. It stands still (ornament.css).
 */
export function OrnamentLayer() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  if (!ORNAMENT_ENABLED || /^\/admin(\/|$)/.test(stripLang(pathname))) return null;
  return <div aria-hidden className="ornament" style={{ backgroundImage: `url(${tile})` }} />;
}
