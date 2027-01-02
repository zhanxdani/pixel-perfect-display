/**
 * Stands on the page as window.posthog until PostHog's script arrives
 * (src/lib/posthog.ts). The form is that of PostHog's own snippet, which the
 * script takes over by: the stub is an array of the calls made so far,
 * [method, ...arguments], and `_i` holds what to start the library with. In
 * another form the script throws and nothing is ever sent. No imports:
 * e2e/support/posthog-stub.test.mjs reads this file in Node.
 */
const METHODS = [
  "capture",
  "identify",
  "alias",
  "register",
  "register_once",
  "reset",
  "opt_out_capturing",
  "opt_in_capturing",
] as const;

type Call = [method: string, ...args: unknown[]];

export type PostHogStub = Call[] &
  Record<(typeof METHODS)[number], (...args: unknown[]) => void> & {
    _i: [key: string, config: Record<string, unknown>][];
    __SV: number;
    people: Call[];
  };

export function posthogStub(key: string, config: Record<string, unknown>): PostHogStub {
  const calls: Call[] = [];
  const queue =
    (method: string) =>
    (...args: unknown[]) =>
      void calls.push([method, ...args]);
  return Object.assign(calls, {
    _i: [[key, config]],
    __SV: 1,
    people: [],
    ...Object.fromEntries(METHODS.map((m) => [m, queue(m)])),
  }) as unknown as PostHogStub;
}
