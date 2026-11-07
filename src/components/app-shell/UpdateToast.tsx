import { RefreshCw } from "lucide-react";
import { useEffect } from "react";
import { toast } from "sonner";
import { useT } from "@/i18n";
import { applyUpdate, usePwa } from "@/lib/pwa";

/**
 * «Доступно обновление» — the server has a newer build than this page
 * (src/lib/pwa.ts). A Sonner toast at the top of the screen that stays until
 * «Обновить»: the bottom of the screen belongs to the tab bar, the booking
 * bar and the catalog bar, and a card there sat on top of them.
 */
export function UpdateToast() {
  const { updateReady } = usePwa();
  const t = useT().appShell.update;
  useEffect(() => {
    if (!updateReady) return;
    toast(t.text, {
      id: "pwa-update",
      duration: Infinity,
      icon: <RefreshCw className="h-4 w-4 text-primary" aria-hidden />,
      action: { label: t.button, onClick: applyUpdate },
    });
  }, [updateReady, t.text, t.button]);
  return null;
}
