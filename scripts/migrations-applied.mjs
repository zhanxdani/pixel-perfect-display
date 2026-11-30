// Before `wrangler deploy` (.github/workflows/deploy.yml): is every migration
// that carries a mark applied in production? The code goes live on its own,
// the migrations are applied by hand (docs/deploy.md, «База»), so code that
// needs a migration the database does not have yet must not go out.
//
// Reads public.cc_migration_marks() over REST with the service key and
// compares it with the files (scripts/migration-marks.mjs). A missing mark:
// exit 1 with what to apply — the site stays on its previous version. No key
// (the repository secret is not set yet): a warning, exit 0.
//
//   SUPABASE_SERVICE_ROLE_KEY=… node scripts/migrations-applied.mjs
//
// SUPABASE_URL defaults to the one in wrangler.jsonc.
import { appendFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { markedMigrations, root } from "./migration-marks.mjs";

const HOW =
  "docs/deploy.md, «База»; затем Actions → Deploy → Run workflow, или следующий push в main";

function summary(text) {
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
}
// A GitHub annotation keeps one line: newlines are written as %0A.
const annotate = (kind, title, text) =>
  console.log(`::${kind} title=${title}::${text.replace(/%/g, "%25").replace(/\n/g, "%0A")}`);

function fail(text) {
  console.log(text);
  annotate("error", "Деплой остановлен: миграции", text);
  summary(`### ❌ Деплой остановлен: миграции\n\n${text}`);
  process.exit(1);
}

function supabaseUrl() {
  if (process.env.SUPABASE_URL) return process.env.SUPABASE_URL;
  const wrangler = readFileSync(join(root, "wrangler.jsonc"), "utf8");
  const m = /"SUPABASE_URL"\s*:\s*"([^"]+)"/.exec(wrangler);
  if (!m) fail("В wrangler.jsonc нет SUPABASE_URL: не знаю, какую базу спросить.");
  return m[1];
}

const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
const required = markedMigrations();

if (!key) {
  const text =
    "Нет секрета репозитория SUPABASE_SERVICE_ROLE_KEY: применены ли миграции, не проверено, деплой идёт дальше. " +
    "Как задать — docs/deploy.md, «Сверка миграций».";
  console.log(text);
  annotate("warning", "Миграции не сверены", text);
  summary(`### ⚠️ Миграции не сверены\n\n${text}`);
  process.exit(0);
}

const url = `${supabaseUrl().replace(/\/+$/, "")}/rest/v1/rpc/cc_migration_marks`;

// Three tries: a network error or a 5xx is worth a second ask, not a red deploy.
async function ask() {
  let last;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: {
          apikey: key,
          authorization: `Bearer ${key}`,
          "content-type": "application/json",
        },
        body: "{}",
        signal: AbortSignal.timeout(15_000),
      });
      if (res.status < 500) return { status: res.status, body: await res.text() };
      last = `HTTP ${res.status}`;
    } catch (e) {
      last = e instanceof Error ? e.message : String(e);
    }
    if (attempt < 3) await new Promise((r) => setTimeout(r, attempt * 5_000));
  }
  fail(
    `Не удалось спросить базу об отметках миграций (${last}). ` +
      "Сайт остаётся на прошлой версии; перезапустите деплой: Actions → Deploy → Run workflow.",
  );
}

const { status, body } = await ask();
let applied;
if (status === 200) {
  try {
    applied = JSON.parse(body);
  } catch {
    applied = null;
  }
  if (!Array.isArray(applied))
    fail(`cc_migration_marks ответила не списком: ${body.slice(0, 200)}`);
} else if (status === 404) {
  // PostgREST answers 404 (PGRST202) for a function it does not know: the
  // migration that creates the marks is not applied yet.
  applied = [];
} else if (status === 401 || status === 403) {
  fail(
    `База не приняла ключ (HTTP ${status}): в секрете SUPABASE_SERVICE_ROLE_KEY должен быть ` +
      "сервисный ключ (service_role / secret) этого проекта Supabase. docs/deploy.md, «Сверка миграций».",
  );
} else {
  fail(`cc_migration_marks: HTTP ${status} ${body.slice(0, 200)}`);
}

const have = new Set(applied);
const missing = required.filter((n) => !have.has(n));
if (missing.length) {
  fail(
    `Сначала примените миграцию ${missing[0]} (${HOW}).\n` +
      `В боевой базе нет отметок ${missing.length} из ${required.length}:\n` +
      missing.map((n) => `- supabase/migrations/${n}.sql`).join("\n"),
  );
}
const text = `Все ${required.length} миграций с отметкой применены в боевой базе (последняя — ${required.at(-1)}).`;
console.log(text);
summary(`### ✅ Миграции\n\n${text}`);
