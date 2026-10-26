import { useNavigate } from "@tanstack/react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useLang, useT } from "@/i18n";
import { useAuth, type ActiveMode } from "@/lib/auth";
import { errorText } from "@/lib/errors";
import type { FileRouteTypes } from "@/routeTree.gen";

export async function setActiveMode(mode: ActiveMode) {
  const { error } = await supabase.rpc("set_active_mode", { mode });
  if (error) throw error;
}

/**
 * Switch mode via set_active_mode, then go to that mode's cabinet, or to `to`
 * (the tab bar: the mode's first tab), without a page reload.
 */
export function useSwitchMode() {
  const { refreshProfile } = useAuth();
  const navigate = useNavigate();
  const lang = useLang();
  const t = useT().nav;
  const qc = useQueryClient();
  const [pending, setPending] = useState(false);

  const switchTo = useCallback(
    async (mode: ActiveMode, to?: FileRouteTypes["to"]) => {
      setPending(true);
      try {
        await setActiveMode(mode);
        await refreshProfile();
        void qc.invalidateQueries();
        await navigate({
          to:
            to ??
            (mode === "organizer" ? "/organizer" : lang === "en" ? "/en/account" : "/account"),
        });
        toast.success(mode === "organizer" ? t.nowOrganizer : t.nowTourist);
      } catch (err) {
        const msg = errorText(err);
        toast.error(msg || t.switchError);
      } finally {
        setPending(false);
      }
    },
    [refreshProfile, navigate, qc, lang, t],
  );

  return { switchTo, pending };
}
