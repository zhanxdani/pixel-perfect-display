import { useTabBarHidden } from "@/components/app-shell/useTabBarHidden";

/**
 * Hides the tab bar while mounted. Placed inside the content of dialogs,
 * sheets and drawers (components/ui), which mounts only while they are open.
 */
export function HideTabBar() {
  useTabBarHidden();
  return null;
}
