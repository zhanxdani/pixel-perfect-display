// Prints every migration file in the order the database got them: files in
// supabase/migrations by the timestamp in their name, the copies in
// drizzle/migrations (made while the site was on Lovable) by the time in
// meta/_journal.json. A migration in supabase/migrations without a copy thus
// comes after the drizzle copies it may build on.
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const root = process.argv[2];
const list = [];

const supa = join(root, "supabase/migrations");
for (const f of readdirSync(supa).filter((f) => f.endsWith(".sql"))) {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})/.exec(f);
  const time = m ? Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]) : 0;
  list.push({ time, path: join(supa, f) });
}

const drizzle = join(root, "drizzle/migrations");
const journal = join(drizzle, "meta/_journal.json");
if (existsSync(journal)) {
  const { entries } = JSON.parse(readFileSync(journal, "utf8"));
  for (const e of entries) list.push({ time: e.when, path: join(drizzle, `${e.tag}.sql`) });
}

list.sort((a, b) => a.time - b.time || a.path.localeCompare(b.path));

// A drizzle copy is the same file under another name; the database got the
// text once. When a copy sorts before or after its original (the journal time
// and the name's timestamp disagree), the second one is skipped: applying the
// same migration twice fails on «already exists».
const seen = new Set();
for (const m of list) {
  const text = readFileSync(m.path, "utf8").replace(/\s+/g, " ").trim();
  if (seen.has(text)) continue;
  seen.add(text);
  console.log(m.path);
}
