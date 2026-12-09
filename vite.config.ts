// The build of the site (docs/deploy.md, «Сборка и деплой»). The plugins and their
// order are the ones the site was built with before it left Lovable:
// tailwindcss, tsconfig paths, TanStack Start, nitro (build only), React.
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, loadEnv } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";

export default defineConfig(({ command, mode }) => {
  // VITE_* from .env and the environment go into the server bundle too: the
  // Supabase client reads import.meta.env on both sides.
  const viteEnv = loadEnv(mode, process.cwd(), "VITE_");
  // The build the e2e specs run on (e2e/run.sh; e2e/README.md, «Собранный
  // сайт»): the build of production with import.meta.env.DEV left on — the
  // /dev/… showcase pages, window.tourriconModules and the analytics events the
  // specs read hang on it — written to a directory of that run (E2E_BUILD_DIR),
  // not to .output.
  const e2eBuild = command === "build" && process.env["E2E_BUILD"] === "1";

  return {
    define: {
      ...Object.fromEntries(
        Object.entries(viteEnv).map(([key, value]) => [
          `import.meta.env.${key}`,
          JSON.stringify(value),
        ]),
      ),
      ...(e2eBuild ? { "import.meta.env.DEV": "true", "import.meta.env.PROD": "false" } : {}),
    },
    css: { transformer: "lightningcss" },
    resolve: {
      alias: { "@": `${process.cwd()}/src` },
      dedupe: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "@tanstack/react-query",
        "@tanstack/query-core",
      ],
    },
    optimizeDeps: {
      include: [
        "react",
        "react-dom",
        "react-dom/client",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        // uqr is only imported by the «Мои eSIM» page (docs/extra.md): prepared at
        // start, so the dev server does not reload the page on its first visit.
        "uqr",
      ],
      ignoreOutdatedRequests: true,
    },
    server: { host: "::", port: 8080 },
    plugins: [
      tailwindcss(),
      tsConfigPaths({ projects: ["./tsconfig.json"] }),
      tanstackStart({
        importProtection: {
          behavior: "error",
          client: { files: ["**/server/**"], specifiers: ["server-only"] },
        },
        // TanStack Start's server entry is src/server.ts (our SSR error wrapper).
        server: { entry: "server" },
      }),
      // The site runs as a Cloudflare Worker with static assets. nitro writes
      // .output/ and the wrangler config for it (wrangler.jsonc in the root is
      // merged in), so `wrangler deploy` needs no arguments.
      ...(command === "build"
        ? [
            nitro({
              preset: "cloudflare-module",
              compatibilityDate: "2026-11-01",
              cloudflare: { nodeCompat: true, deployConfig: true },
              ...(e2eBuild && process.env["E2E_BUILD_DIR"]
                ? { output: { dir: process.env["E2E_BUILD_DIR"] } }
                : {}),
            }),
          ]
        : []),
      viteReact(),
    ],
  };
});
