import { flagOn, ROLLOUT_FLAGS, useFlagRollouts, useFlagViewer } from "@/lib/siteFlags";

/**
 * The rollout flags on for this page, as a hidden mark (docs/flags.md,
 * «Проверка»): DevTools show which flags a browser is in, and the e2e test
 * checks the server and the browser agree. Nothing visible, nothing announced.
 */
export function FlagsProbe() {
  const rollouts = useFlagRollouts();
  const who = useFlagViewer();
  const on = ROLLOUT_FLAGS.filter((key) => flagOn(key, rollouts[key], who));
  return <span hidden aria-hidden data-testid="flags-probe" data-flags-on={on.join(" ")} />;
}
