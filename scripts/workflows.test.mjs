/**
 * What the workflows, the build and docs/deploy.md promise each other
 * (docs/deploy.md, «Проверки перед слиянием»). No packages: the workflows
 * are read as text. «Checks» runs it:
 *
 *   node --test scripts/workflows.test.mjs
 */
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const WORKFLOWS = readdirSync(join(ROOT, ".github/workflows")).filter((f) => f.endsWith(".yml"));

/** The jobs of a workflow: name → its text without the comments. */
function jobs(file) {
  const text = read(`.github/workflows/${file}`).replace(/^\s*#.*$/gm, "");
  const body = text.slice(text.search(/^jobs:$/m));
  const parts = body.split(/^ {2}([\w-]+):$/m).slice(1);
  const found = {};
  for (let i = 0; i < parts.length; i += 2) found[parts[i]] = parts[i + 1];
  return found;
}

test("one version of Node for every job, from .nvmrc", () => {
  assert.match(read(".nvmrc"), /^22\s*$/);
  for (const file of WORKFLOWS) {
    for (const [name, job] of Object.entries(jobs(file))) {
      const where = `${file}, ${name}`;
      assert.doesNotMatch(job, /node-version:/, `${where}: node-version-file, not a number`);
      const setups = job.match(/actions\/setup-node@/g)?.length ?? 0;
      const pinned = job.match(/node-version-file: \.nvmrc/g)?.length ?? 0;
      assert.equal(pinned, setups, `${where}: every setup-node reads .nvmrc`);
      const runsNode = /^\s*(- )?(run: )?(\S+=\S+ )*(node|npm|npx|bunx|bun run) /m.test(job);
      if (runsNode) assert.ok(setups > 0, `${where}: runs Node without setup-node`);
    }
  }
});

test("only main goes out to the site and to the functions", () => {
  for (const file of ["deploy.yml", "deploy-functions.yml"]) {
    const { deploy, "not-main": refusal } = jobs(file);
    assert.match(deploy, /^ {4}if: github\.ref == 'refs\/heads\/main'$/m, file);
    assert.ok(refusal, `${file}: a run on another branch says why nothing went out`);
    assert.match(refusal, /^ {4}if: github\.ref != 'refs\/heads\/main'$/m, file);
    assert.match(refusal, /exit 1/, file);
  }
});

test("every scheduled job is in the table of docs/deploy.md, and no other", () => {
  const scheduled = new Set();
  for (const dir of ["drizzle/migrations", "supabase/migrations"]) {
    for (const file of readdirSync(join(ROOT, dir)).filter((f) => f.endsWith(".sql"))) {
      const sql = read(`${dir}/${file}`).replace(/^\s*--.*$/gm, "");
      for (const [, job] of sql.matchAll(/cron\.schedule\(\s*'([^']+)'/g)) scheduled.add(job);
    }
  }
  assert.ok(scheduled.size > 10, "the migrations were read");
  const section = read("docs/deploy.md").split("### Расписание")[1].split("\n## ")[0];
  const listed = [...section.matchAll(/^\| `([^`]+)`/gm)].map((m) => m[1]);
  assert.deepEqual(listed.sort(), [...scheduled].sort());
});

test("a change of any text the Android app takes from ios/ starts its checks", () => {
  const { tables } = JSON.parse(read("android/strings.json"));
  const workflow = read(".github/workflows/android.yml");
  for (const folder of new Set(tables.map((t) => t.folder ?? "Tourricon"))) {
    assert.ok(workflow.includes(`- "ios/${folder}/*.lproj/**"`), `ios/${folder} is not in paths`);
  }
});

test("the development server answers this computer only", () => {
  assert.match(read("vite.config.ts"), /server: \{ host: "localhost", port: 8080 \}/);
});
