// Node module hooks for the e2e stand (support/local-supabase.mjs): the edge
// functions import packages the Deno way, «npm:<name>@<version>[/path]»
// (supabase/functions/push-notify/index.ts). Node does not know the scheme, so
// such an import resolves to the package installed in the repository's
// node_modules (a devDependency of package.json, pinned to the same version).
// A different installed version is an error: the tests must run the code that
// is deployed.
import { readFileSync } from "node:fs";

const ROOT = new URL("../../", import.meta.url);
const SPECIFIER = /^npm:((?:@[^/@]+\/)?[^/@]+)@([^/]+)(\/.*)?$/;

export async function resolve(specifier, context, next) {
  const m = SPECIFIER.exec(specifier);
  if (!m) return next(specifier, context);
  const [, name, version, sub = ""] = m;
  const installed = JSON.parse(
    readFileSync(new URL(`node_modules/${name}/package.json`, ROOT), "utf8"),
  ).version;
  if (installed !== version) {
    throw new Error(
      `${specifier}: node_modules has ${name}@${installed}; pin ${version} in package.json`,
    );
  }
  return next(`${name}${sub}`, { ...context, parentURL: new URL("package.json", ROOT).href });
}
