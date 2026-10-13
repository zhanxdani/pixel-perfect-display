import { RefreshCw } from "lucide-react";
import { useT } from "@/i18n";
import { applyUpdate, usePwa } from "@/lib/pwa";

/**
 * «Доступно обновление» — the server has a newer build than this page
 * (src/lib/pwa.ts). Above the tab bar when there is one, otherwise at the
 * bottom of the screen.
 */
export function UpdateToast() {
  const { updateReady } = usePwa();
  const t = useT().appShell.update;
  if (!updateReady) return null;
  return (
    <div
      role="status"
      className="glass app-floating fixed z-40 flex items-center gap-3 rounded-full py-1.5 pl-4 pr-1.5"
      style={{
        bottom: "max(var(--tabbar-offset), calc(16px + env(safe-area-inset-bottom)))",
      }}
    >
      <RefreshCw className="h-4 w-4 shrink-0 text-primary" aria-hidden />
      <span className="min-w-0 flex-1 text-[14px] font-semibold text-foreground">{t.text}</span>
      <button
        type="button"
        onClick={applyUpdate}
        className="inline-flex h-10 shrink-0 items-center justify-center rounded-full bg-primary px-4 text-[14px] font-semibold text-primary-foreground transition-colors duration-150 hover:bg-primary/90"
      >
        {t.button}
      </button>
    </div>
  );
}
