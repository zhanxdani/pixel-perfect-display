/**
 * The build the site runs (docs/deploy.md, «Сборка и деплой»): the first
 * seven characters of the commit, set by the Deploy workflow as VITE_RELEASE
 * at build time; «dev» for a local build or the dev server. /api/health
 * returns it, and the smoke test after a deploy compares it with the commit
 * it expects (scripts/smoke.mjs); the error log signs each record with it
 * (src/lib/errorReport.ts, docs/errors.md).
 */
export const RELEASE: string =
  String(import.meta.env["VITE_RELEASE"] ?? "")
    .trim()
    .slice(0, 40) || "dev";
