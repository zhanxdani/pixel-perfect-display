// Repository Health Audit, last step (docs/health-audit.md): turns the
// auditor's draft into the files of the health-audit branch.
//
//   node scripts/health-audit/save.mjs --draft <draft.json> --scope <scope.json> --store <dir> [--check]
//
// <dir> is a checkout of the health-audit branch (empty on the first audit).
// Writes there:
//   audits/<id>/audit.json   the audit, by schema.json#/$defs/audit
//   audits/<id>/report.md    the same for reading
//   registry.json            every finding ever made, in its current state
//   README.md                the state now and the list of audits
//   schema.json              a copy of scripts/health-audit/schema.json
// --check validates and prints the report without writing.
//
// The draft (see .claude/skills/health-audit/SKILL.md, «The draft»):
//   { overview, checks, intersections, findings, still_open, resolved }
// Every finding the registry holds as open has to be in still_open or in
// resolved: an audit never forgets an old finding.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = {};
for (let i = 2; i < process.argv.length; i++) {
  const a = process.argv[i];
  if (a === "--check") args.check = true;
  else if (a.startsWith("--")) args[a.slice(2)] = process.argv[++i];
}
if (!args.draft || !args.scope || !args.store) {
  console.error(
    "usage: save.mjs --draft <draft.json> --scope <scope.json> --store <dir> [--check]",
  );
  process.exit(2);
}
const HERE = path.dirname(fileURLToPath(import.meta.url));
const SCHEMA = JSON.parse(readFileSync(path.join(HERE, "schema.json"), "utf8"));
const readJson = (f) => JSON.parse(readFileSync(f, "utf8"));
const fail = (errors) => {
  console.error(`The draft is not saved:\n${errors.map((e) => `  - ${e}`).join("\n")}`);
  process.exit(1);
};

// ── A validator for the part of JSON Schema that schema.json uses ────────────

function validate(value, schema, at, errors) {
  if (schema.$ref) schema = SCHEMA.$defs[schema.$ref.replace("#/$defs/", "")];
  const type = Array.isArray(value) ? "array" : value === null ? "null" : typeof value;
  if ("const" in schema && value !== schema.const)
    errors.push(`${at}: must be ${JSON.stringify(schema.const)}`);
  if (schema.enum && !schema.enum.includes(value))
    errors.push(`${at}: ${JSON.stringify(value)} is not one of ${schema.enum.join(", ")}`);
  if (schema.type) {
    const ok = schema.type === "integer" ? Number.isInteger(value) : type === schema.type;
    if (!ok) return errors.push(`${at}: must be ${schema.type}, is ${type}`);
  }
  if (type === "string") {
    if (schema.minLength && value.trim().length < schema.minLength)
      errors.push(`${at}: shorter than ${schema.minLength} characters`);
    if (schema.maxLength && value.length > schema.maxLength)
      errors.push(`${at}: longer than ${schema.maxLength} characters`);
    if (schema.pattern && !new RegExp(schema.pattern).test(value))
      errors.push(`${at}: does not match ${schema.pattern}`);
  }
  if (type === "number" && schema.minimum !== undefined && value < schema.minimum)
    errors.push(`${at}: less than ${schema.minimum}`);
  if (type === "array") {
    if (schema.minItems && value.length < schema.minItems)
      errors.push(`${at}: needs at least ${schema.minItems}`);
    if (schema.items) value.forEach((v, i) => validate(v, schema.items, `${at}[${i}]`, errors));
  }
  if (type === "object") {
    for (const k of schema.required ?? []) if (!(k in value)) errors.push(`${at}.${k}: missing`);
    for (const [k, v] of Object.entries(value)) {
      if (schema.properties?.[k]) validate(v, schema.properties[k], `${at}.${k}`, errors);
      else if (schema.additionalProperties === false) errors.push(`${at}.${k}: unknown field`);
    }
  }
}

// ── Read ─────────────────────────────────────────────────────────────────────

const draft = readJson(args.draft);
const scope = readJson(args.scope);
const registryFile = path.join(args.store, "registry.json");
const registry = existsSync(registryFile)
  ? readJson(registryFile)
  : { schema_version: 1, updated_at: "", next_id: 1, audits: [], findings: [] };

const errors = [];
for (const k of ["overview", "checks", "intersections", "findings"])
  if (!(k in draft)) errors.push(`draft.${k}: missing`);
if (errors.length) fail(errors);
draft.still_open ??= [];
draft.resolved ??= [];

const today = new Date().toISOString().slice(0, 10);
let id = today;
for (let n = 2; registry.audits.some((a) => a.id === id); n++) id = `${today}-${n}`;

const known = new Map(registry.findings.map((f) => [f.id, f]));
const scopePrs = new Set(scope.prs.map((p) => p.number));

// ── The findings of this audit ───────────────────────────────────────────────

let nextId = registry.next_id;
const keyToId = new Map();
const fresh = draft.findings.map((f, i) => {
  const { key, ...rest } = f;
  const at = `findings[${i}]`;
  if (rest.id) errors.push(`${at}: a new finding has no id; an old one goes to still_open`);
  if (!key) errors.push(`${at}.key: missing (a short name the intersections refer to)`);
  else if (keyToId.has(key)) errors.push(`${at}.key: "${key}" is used twice`);
  if (rest.pattern !== "single_pr" && (rest.prs?.length ?? 0) < 2)
    errors.push(`${at}: pattern ${rest.pattern} needs two or more pull requests in prs`);
  for (const n of rest.prs ?? [])
    if (!scopePrs.has(n)) errors.push(`${at}.prs: #${n} is not in this audit's scope`);
  const fid = `HA-${String(nextId++).padStart(4, "0")}`;
  keyToId.set(key, fid);
  return { id: fid, ...rest, status: "open", first_seen: id, last_seen: id };
});

const carried = draft.still_open.map((s, i) => {
  const old = known.get(s.id);
  const at = `still_open[${i}]`;
  if (!old) return (errors.push(`${at}: ${s.id} is not in the registry`), null);
  if (old.status !== "open")
    errors.push(`${at}: ${s.id} is ${old.status} in the registry, not open`);
  // The auditor may sharpen an old finding, but not its identity.
  const { id: _id, note: _note, ...changes } = s;
  for (const k of Object.keys(changes))
    if (["status", "first_seen", "last_seen", "resolved_in", "resolution"].includes(k))
      errors.push(`${at}.${k}: set by save.mjs`);
  return { ...old, ...changes, status: "open", last_seen: id };
});

const resolved = draft.resolved.map((r, i) => {
  const old = known.get(r.id);
  const at = `resolved[${i}]`;
  if (!old) return (errors.push(`${at}: ${r.id} is not in the registry`), null);
  if (old.status !== "open") errors.push(`${at}: ${r.id} is already ${old.status}`);
  if (!["fixed", "accepted", "false_positive"].includes(r.status))
    errors.push(`${at}.status: fixed, accepted or false_positive`);
  if (!r.resolution || r.resolution.trim().length < 10)
    errors.push(`${at}.resolution: say what closed it (the pull request, or whose decision)`);
  return { ...old, status: r.status, resolved_in: id, resolution: r.resolution };
});

const mentioned = new Set([...draft.still_open, ...draft.resolved].map((x) => x.id));
if (mentioned.size !== draft.still_open.length + draft.resolved.length)
  errors.push("still_open and resolved name the same finding twice");
for (const f of registry.findings)
  if (f.status === "open" && !mentioned.has(f.id))
    errors.push(
      `${f.id} «${f.title}» is open in the registry: put it in still_open or in resolved`,
    );

const intersections = draft.intersections.map((x, i) => {
  const { findings: refs = [], ...rest } = x;
  const ids = refs.map((r) => {
    if (keyToId.has(r)) return keyToId.get(r);
    if (known.has(r)) return r;
    errors.push(`intersections[${i}].findings: "${r}" is neither a key of a new finding nor an id`);
    return r;
  });
  if (rest.result === "problem" && !ids.length)
    errors.push(`intersections[${i}]: result "problem" names no finding`);
  if (rest.result === "not_checked" && !rest.note)
    errors.push(`intersections[${i}]: result "not_checked" needs a note saying why`);
  return ids.length ? { ...rest, findings: ids } : rest;
});
if (errors.length) fail(errors);

// ── The audit ────────────────────────────────────────────────────────────────

const SEVERITIES = SCHEMA.$defs.severity.enum;
const open = [...fresh, ...carried].sort(
  (a, b) =>
    SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || a.id.localeCompare(b.id),
);
const count = (list, field, values) =>
  Object.fromEntries(
    values.map((v) => [v, list.filter((f) => f[field] === v).length]).filter(([, n]) => n),
  );
const audit = {
  schema_version: 1,
  id,
  created_at: new Date().toISOString(),
  ...(registry.audits.length ? { previous: registry.audits.at(-1).id } : {}),
  scope: {
    base: scope.base,
    head: scope.head,
    prs: scope.prs.map((p) => ({
      number: p.number,
      title: p.title,
      merged_at: p.merged_at,
      layers: p.layers,
    })),
  },
  checks: draft.checks,
  overview: draft.overview,
  summary: {
    open: open.length,
    new: fresh.length,
    carried: carried.length,
    resolved: resolved.length,
    by_severity: count(open, "severity", SEVERITIES),
    by_category: count(open, "category", SCHEMA.$defs.category.enum),
    by_pattern: count(open, "pattern", SCHEMA.$defs.pattern.enum),
  },
  intersections,
  findings: open,
  resolved,
};
validate(audit, { $ref: "#/$defs/audit" }, "audit", errors);

const changed = new Map([...open, ...resolved].map((f) => [f.id, f]));
const newRegistry = {
  schema_version: 1,
  updated_at: audit.created_at,
  next_id: nextId,
  audits: [
    ...registry.audits,
    {
      id,
      created_at: audit.created_at,
      head: scope.head,
      prs: scope.prs.map((p) => p.number),
      open: open.length,
      new: fresh.length,
      resolved: resolved.length,
    },
  ],
  findings: [...registry.findings.map((f) => changed.get(f.id) ?? f), ...fresh],
};
validate(newRegistry, { $ref: "#/$defs/registry" }, "registry", errors);
if (errors.length) fail(errors);

// ── For reading ──────────────────────────────────────────────────────────────

const RU = {
  severity: { critical: "Критично", high: "Высокая", medium: "Средняя", low: "Низкая" },
  category: {
    logic: "Логика",
    security: "Безопасность",
    database: "База данных",
    api: "API",
    performance: "Скорость",
    dependencies: "Зависимости",
    architecture: "Архитектура",
    regression: "Регрессия",
    testing: "Тесты",
  },
  pattern: { cross_pr: "на стыке PR", recurring: "повторяется", single_pr: "один PR" },
  confidence: { confirmed: "проверено", likely: "вероятно" },
  check: { passed: "прошло", failed: "не прошло", not_run: "не запускалось" },
  checkName: {
    build: "Сборка (`bun run build`)",
    lint: "Линтер (`bun run lint`)",
    sql_tests: "SQL-тесты (`supabase/tests`)",
    e2e: "Тесты в браузере (`e2e`)",
    dependencies: "Зависимости (`bun audit`)",
  },
  result: { clean: "чисто", problem: "проблема", not_checked: "не проверено" },
  status: { fixed: "исправлено", accepted: "принято как есть", false_positive: "не проблема" },
};
const prList = (ns) => ns.map((n) => `#${n}`).join(", ");
const cell = (s) =>
  String(s ?? "")
    .replace(/\|/g, "\\|")
    .replace(/\n+/g, " ");
const where = (f) =>
  f.files.map((x) => `\`${x.path}${x.line ? `:${x.line}` : ""}\`${x.note ? ` — ${x.note}` : ""}`);

function findingMd(f) {
  return [
    `### ${f.id} · ${f.title}`,
    "",
    `**${RU.severity[f.severity]}** · ${RU.category[f.category]} · ${RU.pattern[f.pattern]} · ${RU.confidence[f.confidence]} · PR ${prList(f.prs)}${f.first_seen !== id ? ` · найдено в аудите ${f.first_seen}` : ""}`,
    "",
    `**Что не так.** ${f.problem}`,
    "",
    `**Как проверено.** ${f.evidence}`,
    "",
    `**Чем грозит.** ${f.impact}`,
    "",
    `**Что сделать.** ${f.recommendation}`,
    "",
    "**Где:**",
    ...where(f).map((w) => `- ${w}`),
    "",
  ].join("\n");
}

function reportMd() {
  const s = audit.summary;
  const out = [
    `# Здоровье репозитория — ${id}`,
    "",
    `Проверено ${scope.prs.length} PR: #${scope.prs[0].number} … #${scope.prs.at(-1).number}, main на \`${scope.head.slice(0, 7)}\`. Данные для программ — [audit.json](audit.json).`,
    "",
    audit.overview,
    "",
    "## Итог",
    "",
    `Открыто **${s.open}**: новых ${s.new}, осталось с прошлых аудитов ${s.carried}. Закрыто ${s.resolved}.`,
    "",
  ];
  if (s.open) {
    out.push("| Серьёзность | Находок |", "| --- | --- |");
    for (const v of SEVERITIES)
      if (s.by_severity[v]) out.push(`| ${RU.severity[v]} | ${s.by_severity[v]} |`);
    out.push(
      "",
      "| № | Серьёзность | Раздел | Вид | PR | Находка |",
      "| --- | --- | --- | --- | --- | --- |",
    );
    for (const f of open)
      out.push(
        `| ${f.id} | ${RU.severity[f.severity]} | ${RU.category[f.category]} | ${RU.pattern[f.pattern]} | ${prList(f.prs)} | ${cell(f.title)} |`,
      );
    out.push("");
  }
  out.push(
    "## Автоматические проверки",
    "",
    "| Проверка | Итог | Заметка |",
    "| --- | --- | --- |",
  );
  for (const [k, name] of Object.entries(RU.checkName))
    out.push(`| ${name} | ${RU.check[audit.checks[k].status]} | ${cell(audit.checks[k].note)} |`);
  out.push("", "## Пересечения PR", "");
  if (intersections.length) {
    out.push("| PR | Что общего | Итог | Заметка |", "| --- | --- | --- | --- |");
    for (const x of intersections)
      out.push(
        `| ${prList(x.prs)} | ${cell(x.subject)} | ${RU.result[x.result]}${x.findings ? `: ${x.findings.join(", ")}` : ""} | ${cell(x.note)} |`,
      );
  } else out.push("PR этого аудита не пересекаются.");
  out.push("");
  for (const p of SCHEMA.$defs.pattern.enum) {
    const list = open.filter((f) => f.pattern === p);
    if (!list.length) continue;
    out.push(
      `## ${{ cross_pr: "Проблемы на стыке PR", recurring: "Повторяющиеся проблемы", single_pr: "Проблемы отдельных PR" }[p]}`,
      "",
      ...list.map(findingMd),
    );
  }
  if (resolved.length) {
    out.push("## Закрыто этим аудитом", "");
    for (const f of resolved)
      out.push(`- **${f.id}** ${f.title} — ${RU.status[f.status]}: ${f.resolution}`);
    out.push("");
  }
  out.push(
    "## Что проверялось",
    "",
    "| PR | Слито | Слои | Название |",
    "| --- | --- | --- | --- |",
  );
  for (const p of scope.prs)
    out.push(
      `| #${p.number} | ${p.merged_at.slice(0, 10)} | ${p.layers.join(", ")} | ${cell(p.title)} |`,
    );
  return out.join("\n") + "\n";
}

function readmeMd() {
  const all = newRegistry.findings.filter((f) => f.status === "open");
  all.sort(
    (a, b) =>
      SEVERITIES.indexOf(a.severity) - SEVERITIES.indexOf(b.severity) || a.id.localeCompare(b.id),
  );
  const out = [
    "# Здоровье репозитория",
    "",
    "Результаты проверок «Repository Health Audit» сайта tourricon.com. Ветку ведёт `scripts/health-audit/save.mjs` из `main`; руками файлы здесь не правят. Как устроена проверка — `docs/health-audit.md` в `main`.",
    "",
    "| Файл | Что в нём |",
    "| --- | --- |",
    "| `registry.json` | все находки всех аудитов в текущем состоянии (`schema.json#/$defs/registry`) |",
    "| `audits/<дата>/audit.json` | один аудит: какие PR, проверки, пересечения, находки (`schema.json#/$defs/audit`) |",
    "| `audits/<дата>/report.md` | тот же аудит для чтения |",
    "| `schema.json` | JSON Schema (draft 2020-12) обоих файлов |",
    "",
    `## Сейчас открыто: ${all.length}`,
    "",
  ];
  if (all.length) {
    out.push(
      "| № | Серьёзность | Раздел | Вид | Находка | С аудита |",
      "| --- | --- | --- | --- | --- | --- |",
    );
    for (const f of all)
      out.push(
        `| ${f.id} | ${RU.severity[f.severity]} | ${RU.category[f.category]} | ${RU.pattern[f.pattern]} | ${cell(f.title)} | [${f.first_seen}](audits/${f.first_seen}/report.md) |`,
      );
    out.push("");
  }
  out.push(
    "## Аудиты",
    "",
    "| Аудит | PR | Открыто | Новых | Закрыто |",
    "| --- | --- | --- | --- | --- |",
  );
  for (const a of [...newRegistry.audits].reverse())
    out.push(
      `| [${a.id}](audits/${a.id}/report.md) | #${Math.min(...a.prs)} … #${Math.max(...a.prs)} (${a.prs.length}) | ${a.open} | ${a.new} | ${a.resolved} |`,
    );
  return out.join("\n") + "\n";
}

// ── Write ────────────────────────────────────────────────────────────────────

const report = reportMd();
if (args.check) {
  console.log(report);
  console.log(
    `The draft is valid: audit ${id}, ${fresh.length} new, ${carried.length} carried, ${resolved.length} resolved. Nothing written.`,
  );
  process.exit(0);
}
const dir = path.join(args.store, "audits", id);
mkdirSync(dir, { recursive: true });
const json = (v) => JSON.stringify(v, null, 2) + "\n";
writeFileSync(path.join(dir, "audit.json"), json(audit));
writeFileSync(path.join(dir, "report.md"), report);
writeFileSync(registryFile, json(newRegistry));
writeFileSync(path.join(args.store, "README.md"), readmeMd());
writeFileSync(path.join(args.store, "schema.json"), readFileSync(path.join(HERE, "schema.json")));
console.log(
  `Audit ${id}: ${open.length} open (${fresh.length} new, ${carried.length} carried), ${resolved.length} resolved.`,
);
console.log(`Written to ${dir}`);
