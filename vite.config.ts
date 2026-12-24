// The build of the site (docs/deploy.md, «Сборка и деплой»). The plugins and their
// order are the ones the site was built with before it left Lovable:
// tailwindcss, tsconfig paths, TanStack Start, nitro (build only), React.
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/react-start/plugin/vite";
import viteReact from "@vitejs/plugin-react";
import { nitro } from "nitro/vite";
import { defineConfig, loadEnv, type Plugin } from "vite";
import tsConfigPaths from "vite-tsconfig-paths";

/**
 * «virtual:language-files»: the browser's file with the texts of each language
 * (src/i18n/<lang>.ts), for the server, which asks for the page's one in the
 * headers of the answer (src/server.ts). The browser's part of the site is
 * built before the server's; in development there are no such files.
 */
function languageFiles(): Plugin {
  const ID = "virtual:language-files";
  const files: Record<string, string> = {};
  return {
    name: "tourricon:language-files",
    sharedDuringBuild: true,
    resolveId: (id) => (id === ID ? `\0${ID}` : undefined),
    load: (id) => (id === `\0${ID}` ? `export default ${JSON.stringify(files)};` : undefined),
    generateBundle(_, bundle) {
      if (this.environment.name !== "client") return;
      for (const file of Object.values(bundle)) {
        if (file.type !== "chunk") continue;
        for (const id of file.moduleIds) {
          const lang = /\/src\/i18n\/(ru|en|ky)\.ts$/.exec(id)?.[1];
          if (lang) files[lang] = `/${file.fileName}`;
        }
      }
      if (Object.keys(files).length !== 3)
        this.error(`Expected a file for each language, got ${JSON.stringify(files)}`);
    },
  };
}

export default defineConfig(({ command, mode }) => {
  // VITE_* from .env and the environment go into the server bundle too: the
  // Supabase client reads import.meta.env on both sides.
  const viteEnv = loadEnv(mode, process.cwd(), "VITE_");

  return {
    define: Object.fromEntries(
      Object.entries(viteEnv).map(([key, value]) => [
        `import.meta.env.${key}`,
        JSON.stringify(value),
      ]),
    ),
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
    // This computer only (health audit HA-0093): a development server open to the
    // network runs other people's requests. To open it on a phone in your own
    // network: bun run dev --host.
    server: { host: "localhost", port: 8080 },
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
            }),
          ]
        : []),
      viteReact(),
      languageFiles(),
    ],
  };
});
