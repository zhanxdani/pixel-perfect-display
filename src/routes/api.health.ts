import { createFileRoute } from "@tanstack/react-router";
import { RELEASE } from "@/lib/release";
import { rpc } from "@/lib/rpc";

// GET /api/health (docs/deploy.md, «Smoke-тест и откат»): which build answers
// and whether it reaches the database. Read by scripts/smoke.mjs after every
// deploy; never cached. db: one call of get_site_flags — the lightest read
// every page already makes — past the server's short memory, within 3 s.
const DB_TIMEOUT_MS = 3000;

async function databaseAnswers(): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<false>((resolve) => {
    timer = setTimeout(() => resolve(false), DB_TIMEOUT_MS);
  });
  const call = rpc<unknown>("get_site_flags").then(
    () => true,
    () => false,
  );
  try {
    return await Promise.race([call, timeout]);
  } finally {
    clearTimeout(timer);
  }
}

export const Route = createFileRoute("/api/health")({
  server: {
    handlers: {
      GET: async () => {
        const db = (await databaseAnswers()) ? "ok" : "fail";
        return new Response(
          JSON.stringify({ release: RELEASE, time: new Date().toISOString(), db }),
          {
            // 503 when the database does not answer: a monitor that reads only
            // the status sees it too.
            status: db === "ok" ? 200 : 503,
            headers: {
              "content-type": "application/json; charset=utf-8",
              "cache-control": "no-store",
            },
          },
        );
      },
    },
  },
});
