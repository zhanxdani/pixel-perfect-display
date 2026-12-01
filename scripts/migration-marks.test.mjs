// Tests of scripts/migration-marks-guard.mjs and scripts/migrations-applied.mjs
// (docs/deploy.md, «База»). «Checks» runs them in «SQL tests».
//
//   node --test scripts/migration-marks.test.mjs
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, describe, test } from "node:test";
import {
  FIRST_MARKED,
  markLine,
  markedMigrations,
  migrationsAt,
  orderProblems,
  root,
  unmarkedMigrations,
} from "./migration-marks.mjs";

// A migration from before the marks (scripts/migration-marks-unmarked.txt).
const OLD = [...unmarkedMigrations()].sort()[0];

// Async: spawnSync would block the test server the script asks.
const node = (args, env = {}) =>
  new Promise((done) => {
    const p = spawn(process.execPath, args, { env: { ...process.env, ...env } });
    let out = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (out += d));
    p.on("close", (code) => done({ code, out }));
  });

describe("migration-marks-guard", () => {
  const dirs = [];
  after(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));

  // A migrations dir with the first marked file and the given others.
  function fixture(files) {
    const dir = mkdtempSync(join(tmpdir(), "marks-"));
    dirs.push(dir);
    writeFileSync(
      join(dir, `${FIRST_MARKED}.sql`),
      `create table t ();\n${markLine(FIRST_MARKED)}\n`,
    );
    for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, `${name}.sql`), text);
    return dir;
  }
  const guard = (dir) =>
    spawnSync(process.execPath, [join(root, "scripts/migration-marks-guard.mjs"), dir], {
      encoding: "utf8",
    });

  test("the repository's migrations pass", () => {
    const r = spawnSync(process.execPath, [join(root, "scripts/migration-marks-guard.mjs")], {
      encoding: "utf8",
    });
    assert.equal(r.status, 0, r.stdout);
  });

  test("the marks migration ends with its own mark", () => {
    const text = readFileSync(join(root, `supabase/migrations/${FIRST_MARKED}.sql`), "utf8");
    assert.ok(text.trimEnd().endsWith(markLine(FIRST_MARKED)));
  });

  test("a later migration with its mark passes; the listed old ones need none; comments may follow", () => {
    const dir = fixture({
      [OLD]: "select 1;\n",
      "20261201000000_cc_next": `select 1;\n\n${markLine("20261201000000_cc_next")}\n\n-- the end\n`,
      "20261202000000_cc_spaced":
        "select 1;\nINSERT INTO cc_migration_marks (name)\n  VALUES ('20261202000000_cc_spaced')\n  ON CONFLICT DO NOTHING;\n",
    });
    const r = guard(dir);
    assert.equal(r.status, 0, r.stdout);
  });

  test("a later migration without a mark fails", () => {
    const r = guard(fixture({ "20261201000000_cc_next": "select 1;\n" }));
    assert.equal(r.status, 1);
    assert.match(r.stdout, /20261201000000_cc_next\.sql: no mark/);
  });

  // HA-0044: #221 went out without a mark under a timestamp before the marks.
  test("a new migration named before the marks began needs its mark too", () => {
    const name = "20261129222500_cc_zz_probe";
    assert.ok(name < FIRST_MARKED);
    const r = guard(fixture({ [name]: "select 1;\n" }));
    assert.equal(r.status, 1);
    assert.match(r.stdout, /20261129222500_cc_zz_probe\.sql: no mark/);
    assert.equal(guard(fixture({ [name]: `select 1;\n${markLine(name)}\n` })).status, 0);
  });

  test("the list of unmarked migrations is closed: the old ones and the flags migration of #221", () => {
    const unmarked = [...unmarkedMigrations()].sort();
    assert.equal(unmarked.length, 83);
    assert.ok(unmarked.every((n) => n < FIRST_MARKED));
    assert.ok(unmarked.includes("20261129221000_cc_flag_rollout"));
    // None of them is waited for by Deploy; every other file of the repository is.
    const marked = markedMigrations();
    assert.ok(marked.includes(FIRST_MARKED));
    assert.ok(!marked.some((n) => unmarked.includes(n)));
  });

  test("a new migration is named after the last merged one", () => {
    const dir = fixture({
      "20261130000000_cc_merged": `select 1;\n${markLine("20261130000000_cc_merged")}\n`,
      "20261129230000_cc_late": `select 1;\n${markLine("20261129230000_cc_late")}\n`,
      "20261201000000_cc_new": `select 1;\n${markLine("20261201000000_cc_new")}\n`,
    });
    const merged = [FIRST_MARKED, "20261130000000_cc_merged"];
    const problems = orderProblems(merged, dir);
    assert.equal(problems.length, 1);
    assert.match(
      problems[0],
      /20261129230000_cc_late\.sql: named before 20261130000000_cc_merged\.sql/,
    );
    assert.deepEqual(orderProblems([], dir), []);
  });

  test("--base: the repository against its own HEAD passes; an unknown ref fails", () => {
    assert.ok(migrationsAt("HEAD")?.includes(FIRST_MARKED));
    assert.equal(migrationsAt("refs/heads/no-such-branch-zz"), null);
    const ok = spawnSync(
      process.execPath,
      [join(root, "scripts/migration-marks-guard.mjs"), "--base", "HEAD"],
      { encoding: "utf8" },
    );
    assert.equal(ok.status, 0, ok.stdout);
    const bad = spawnSync(
      process.execPath,
      [join(root, "scripts/migration-marks-guard.mjs"), "--base", "refs/heads/no-such-branch-zz"],
      { encoding: "utf8" },
    );
    assert.equal(bad.status, 1);
    assert.match(bad.stdout, /cannot read supabase\/migrations/);
  });

  test("a mark with another file's name fails", () => {
    const r = guard(
      fixture({ "20261201000000_cc_next": `select 1;\n${markLine("20261130000000_cc_copied")}\n` }),
    );
    assert.equal(r.status, 1);
    assert.match(
      r.stdout,
      /20261201000000_cc_next\.sql: ends with the mark of «20261130000000_cc_copied»/,
    );
  });

  test("a mark that is not the last statement fails", () => {
    const r = guard(
      fixture({ "20261201000000_cc_next": `${markLine("20261201000000_cc_next")}\nselect 1;\n` }),
    );
    assert.equal(r.status, 1);
    assert.match(r.stdout, /20261201000000_cc_next\.sql: its mark .* is not the last statement/);
  });

  test("the first marked migration must be there", () => {
    const dir = fixture({});
    rmSync(join(dir, `${FIRST_MARKED}.sql`));
    const r = guard(dir);
    assert.equal(r.status, 1);
    assert.match(r.stdout, /the marks start with it/);
  });
});

describe("migrations-applied", () => {
  const required = markedMigrations();
  let answer = { status: 200, body: "[]" };
  let seen;
  const server = createServer((req, res) => {
    seen = {
      url: req.url,
      method: req.method,
      apikey: req.headers.apikey,
      auth: req.headers.authorization,
    };
    res.writeHead(answer.status, { "content-type": "application/json" });
    res.end(answer.body);
  });
  const ready = new Promise((r) => server.listen(0, "127.0.0.1", r));
  after(() => server.close());

  async function run(env) {
    await ready;
    const { port } = server.address();
    return node([join(root, "scripts/migrations-applied.mjs")], {
      SUPABASE_URL: `http://127.0.0.1:${port}`,
      GITHUB_STEP_SUMMARY: "",
      ...env,
    });
  }

  test("no key, skip (the default): a warning that says nothing was checked, the deploy goes on", async () => {
    for (const env of [{}, { MIGRATIONS_WITHOUT_KEY: "skip" }]) {
      seen = undefined;
      const r = await run({ SUPABASE_SERVICE_ROLE_KEY: "", MIGRATIONS_WITHOUT_KEY: "", ...env });
      assert.equal(r.code, 0, r.out);
      assert.match(r.out, /::warning .*SUPABASE_SERVICE_ROLE_KEY/);
      assert.match(r.out, /НЕ ПРОВЕРЕНО/);
      assert.ok(r.out.includes(`Не проверено миграций с отметкой: ${required.length}`), r.out);
      assert.equal(seen, undefined, "the database is not asked without a key");
    }
  });

  test("no key, stop: red, the site stays on its previous version", async () => {
    const r = await run({ SUPABASE_SERVICE_ROLE_KEY: "", MIGRATIONS_WITHOUT_KEY: "stop" });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /::error .*SUPABASE_SERVICE_ROLE_KEY/);
    assert.match(r.out, /Сайт остаётся на прошлой версии/);
  });

  test("no key, an unknown mode: red", async () => {
    const r = await run({ SUPABASE_SERVICE_ROLE_KEY: "", MIGRATIONS_WITHOUT_KEY: "maybe" });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /ожидается skip или stop/);
  });

  test("every mark there: passes, asking the RPC with the service key", async () => {
    answer = { status: 200, body: JSON.stringify(["20200101000000_other", ...required]) };
    const r = await run({ SUPABASE_SERVICE_ROLE_KEY: "service-key" });
    assert.equal(r.code, 0, r.out);
    assert.deepEqual(seen, {
      url: "/rest/v1/rpc/cc_migration_marks",
      method: "POST",
      apikey: "service-key",
      auth: "Bearer service-key",
    });
  });

  test("a mark missing: red, naming the migration to apply", async () => {
    answer = { status: 200, body: JSON.stringify(required.slice(0, -1)) };
    const r = await run({ SUPABASE_SERVICE_ROLE_KEY: "service-key" });
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(`Сначала примените миграцию ${required.at(-1)}`), r.out);
    assert.match(r.out, /::error /);
  });

  test("the marks function itself missing (404): red, naming the marks migration", async () => {
    answer = { status: 404, body: '{"code":"PGRST202"}' };
    const r = await run({ SUPABASE_SERVICE_ROLE_KEY: "service-key" });
    assert.equal(r.code, 1, r.out);
    assert.ok(r.out.includes(`Сначала примените миграцию ${FIRST_MARKED}`), r.out);
  });

  test("a wrong key (401): red, about the key", async () => {
    answer = { status: 401, body: '{"code":"42501"}' };
    const r = await run({ SUPABASE_SERVICE_ROLE_KEY: "anon-key" });
    assert.equal(r.code, 1, r.out);
    assert.match(r.out, /не приняла ключ \(HTTP 401\)/);
  });
});
