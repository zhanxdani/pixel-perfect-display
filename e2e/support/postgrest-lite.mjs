// A small stand-in for PostgREST, for environments where the real binary
// cannot be installed (e2e/README.md, «Если нет PostgREST»). It speaks the
// part of PostgREST's HTTP API that supabase-js and this app use:
//
//   GET    /table?select=a,b,alias:c,other(x,y),other!inner(z)&col=op.value&order=…&limit=&offset=
//   POST   /table               insert (object or array), Prefer: return=…, resolution=merge-duplicates, ?on_conflict=
//   PATCH  /table?filters       update
//   DELETE /table?filters       delete
//   POST   /rpc/fn              function call, JSON args; GET /rpc/fn?arg=value
//   HEAD                        like GET without a body
//   Accept: application/vnd.pgrst.object+json (single / maybeSingle), Prefer: count=exact, Range
//
// Every request runs in one transaction as the JWT's role (anon when there is
// none) with request.jwt.claims / request.jwt.claim.* set, like PostgREST.
// Errors come back as {code, message, details, hint} with PostgREST's status
// codes, so the app's error handling sees what it sees in production.
//
// Configured like PostgREST: PGRST_DB_URI, PGRST_JWT_SECRET, PGRST_SERVER_PORT,
// PGRST_SERVER_HOST, PGRST_DB_ANON_ROLE. Needs the `postgres` package of the app.
import { createServer } from "node:http";
import { createHmac } from "node:crypto";
import postgres from "postgres";

const DB_URI = process.env.PGRST_DB_URI;
const JWT_SECRET = process.env.PGRST_JWT_SECRET;
const PORT = Number(process.env.PGRST_SERVER_PORT ?? 3000);
const HOST = process.env.PGRST_SERVER_HOST ?? "127.0.0.1";
const ANON_ROLE = process.env.PGRST_DB_ANON_ROLE ?? "anon";
if (!DB_URI || !JWT_SECRET) {
  console.error("PGRST_DB_URI and PGRST_JWT_SECRET are required");
  process.exit(1);
}
/** A moment as PostgreSQL's to_json writes it, from its text form («2026-03-01 10:00:00.123456+00»). */
function jsonMoment(text) {
  return text.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00");
}
const moment = (x) => (x instanceof Date ? x.toISOString() : x);
const sql = postgres(DB_URI, {
  max: 6,
  onnotice: () => {},
  types: {
    // Filter and argument values arrive as strings: "true" must stay true.
    bool: {
      to: 16,
      from: [16],
      serialize: (x) => (x === true || x === "true" || x === "t" ? "t" : "f"),
      parse: (x) => x === "t",
    },
    // Like PostgREST's JSON: dates as «2026-03-01», not Date objects shifted
    // into UTC; bigint and numeric as numbers.
    date: { to: 1082, from: [1082], serialize: (x) => x, parse: (x) => x },
    // Moments too, to the microsecond: «2026-03-01T10:00:00.123456+00:00». A
    // Date would cut them to milliseconds, and a page that sends one back
    // («changed after …») would be told about the same row again.
    timestamptz: { to: 1184, from: [1184], serialize: moment, parse: jsonMoment },
    timestamp: { to: 1114, from: [1114], serialize: moment, parse: jsonMoment },
    bigint: { to: 20, from: [20], serialize: (x) => String(x), parse: (x) => Number(x) },
    numeric: { to: 1700, from: [1700], serialize: (x) => String(x), parse: (x) => Number(x) },
  },
});

/* ---------------- schema cache ---------------- */

/** Foreign keys of the public schema: [{table, columns, ftable, fcolumns, name}]. */
let fks = null;
/** Function signatures: name → [{args: [{name, type}], retset, rettype, retcomposite}]. */
let fns = null;
/** Column types: table → Map(column → type), like PostgREST's schema cache. */
let columns = null;
async function loadSchema() {
  columns = new Map();
  for (const r of await sql.unsafe(`
    select c.relname as "table", a.attname as column, format_type(a.atttypid, a.atttypmod) as type
    from pg_attribute a join pg_class c on c.oid = a.attrelid join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relkind in ('r', 'v', 'm', 'p') and a.attnum > 0 and not a.attisdropped`)) {
    if (!columns.has(r.table)) columns.set(r.table, new Map());
    columns.get(r.table).set(r.column, r.type);
  }
  fks = (
    await sql.unsafe(`
      select c.conname as name, t.relname as "table", ft.relname as ftable,
        array(select a.attname from unnest(c.conkey) k join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k) as columns,
        array(select a.attname from unnest(c.confkey) k join pg_attribute a on a.attrelid = c.confrelid and a.attnum = k) as fcolumns
      from pg_constraint c
      join pg_class t on t.oid = c.conrelid join pg_namespace n on n.oid = t.relnamespace
      join pg_class ft on ft.oid = c.confrelid
      where c.contype = 'f' and n.nspname = 'public'`)
  ).map((r) => ({ ...r }));
  const rows = await sql.unsafe(`
    select p.proname as name, p.proretset as retset, pg_get_function_result(p.oid) as result,
      pg_get_function_identity_arguments(p.oid) as identity,
      (select count(*) from unnest(p.proargmodes) m where m in ('o', 't', 'b')) as outs,
      p.pronargdefaults as defaults
    from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'`);
  fns = new Map();
  for (const r of rows) {
    const list = fns.get(r.name) ?? [];
    // «_search text, _limit integer, p_until timestamp with time zone»: the IN arguments only.
    const args = splitTop(r.identity)
      .map((part) => /^(?:VARIADIC\s+)?(?:(\S+)\s+)?(.+)$/.exec(part.trim()))
      .filter(Boolean)
      .map((m) => ({ name: m[1] ?? "", type: m[2] }));
    list.push({
      args,
      retset: r.retset,
      rettype: r.result,
      composite: r.retset || /^TABLE\(|^SETOF |^record$/i.test(r.result) || Number(r.outs) > 0,
      defaults: Number(r.defaults),
    });
    fns.set(r.name, list);
  }
}

/* ---------------- helpers ---------------- */

const ident = (s) => `"${String(s).replace(/"/g, '""')}"`;
const colType = (table, column) => columns?.get(table)?.get(column) ?? "text";
const isJson = (type) => /^jsonb?$/.test(type);
/** A value for a typed parameter: JSON stays an object, booleans become booleans, the rest text. */
function typed(value, type) {
  if (value === null || value === undefined) return null;
  if (isJson(type)) {
    if (typeof value === "string") {
      try {
        return JSON.parse(value);
      } catch {
        return value;
      }
    }
    return value;
  }
  if (type === "boolean") return value === true || value === "true" || value === "t";
  if (/\[\]$/.test(type) && Array.isArray(value)) return value;
  return typeof value === "object" ? JSON.stringify(value) : value;
}
class HttpError extends Error {
  constructor(status, body) {
    super(body.message);
    this.status = status;
    this.body = body;
  }
}

function verifyJwt(token) {
  const [head, body, sig] = String(token ?? "").split(".");
  if (!head || !body || !sig) return null;
  const expected = createHmac("sha256", JWT_SECRET).update(`${head}.${body}`).digest("base64url");
  if (expected !== sig) return null;
  const payload = JSON.parse(Buffer.from(body, "base64url").toString());
  if (payload.exp && payload.exp < Date.now() / 1000) return null;
  return payload;
}

/** Splits on `sep` outside parentheses and double quotes. */
function splitTop(s, sep = ",") {
  const out = [];
  let depth = 0;
  let quoted = false;
  let cur = "";
  for (const ch of s) {
    if (ch === '"') quoted = !quoted;
    if (!quoted) {
      if (ch === "(") depth++;
      if (ch === ")") depth--;
      if (ch === sep && depth === 0) {
        out.push(cur);
        cur = "";
        continue;
      }
    }
    cur += ch;
  }
  if (cur !== "") out.push(cur);
  return out.map((x) => x.trim()).filter(Boolean);
}

/** `select=` → [{kind:"column", name, alias, json}, {kind:"embed", table, alias, inner, hint, select}] */
function parseSelect(s) {
  if (!s) return [{ kind: "column", name: "*" }];
  return splitTop(s).map((part) => {
    const m = /^(?:([^:(!]+):)?([^(!]+)(!inner|!left)?(?:!([^(]+))?\((.*)\)$/s.exec(part);
    if (m) {
      return {
        kind: "embed",
        alias: m[1] ?? m[2],
        table: m[2],
        inner: m[3] === "!inner",
        hint: m[4] ?? null,
        select: parseSelect(m[5]),
      };
    }
    const c = /^(?:([^:]+):)?(.+)$/.exec(part);
    const name = c[2];
    // JSON paths: col->key, col->>key
    const json = /^([a-zA-Z_][a-zA-Z0-9_]*)((->>?[a-zA-Z0-9_]+)+)$/.exec(name);
    return {
      kind: "column",
      name: json ? json[1] : name,
      path: json ? json[2] : null,
      alias: c[1] ?? (json ? name.split(/->>?/).pop() : null),
    };
  });
}

/** PostgREST literal in a filter value: unquotes "…", keeps the rest. */
function unquote(v) {
  if (v.startsWith('"') && v.endsWith('"')) return v.slice(1, -1).replace(/\\"/g, '"');
  return v;
}

const OPS = {
  eq: "=",
  neq: "<>",
  gt: ">",
  gte: ">=",
  lt: "<",
  lte: "<=",
  like: "LIKE",
  ilike: "ILIKE",
  cs: "@>",
  cd: "<@",
  ov: "&&",
};

/** One filter `col=op.value` → SQL with params. */
function filterSql(column, raw, params, qualify, table) {
  const type = colType(table, column);
  const cast = isJson(type) ? "::jsonb" : `::${type}`;
  let negate = false;
  let rest = raw;
  if (rest.startsWith("not.")) {
    negate = true;
    rest = rest.slice(4);
  }
  const dot = rest.indexOf(".");
  const op = dot < 0 ? rest : rest.slice(0, dot);
  const value = dot < 0 ? "" : rest.slice(dot + 1);
  const col = qualify(column);
  let expr;
  if (op === "is") {
    const v = value.toLowerCase();
    expr = `${col} IS ${v === "null" ? "NULL" : v === "true" ? "TRUE" : v === "false" ? "FALSE" : "NULL"}`;
  } else if (op === "in") {
    const items = splitTop(value.replace(/^\(|\)$/g, "")).map(unquote);
    if (items.length === 0) expr = "FALSE";
    else {
      const ph = items.map((it) => {
        params.push(typed(it, type));
        return `$${params.length}${cast}`;
      });
      expr = `${col} IN (${ph.join(", ")})`;
    }
  } else if (op === "cs" || op === "cd" || op === "ov") {
    // {a,b} array literals, or JSON.
    params.push(typed(value, type));
    expr = `${col} ${OPS[op]} $${params.length}${cast}`;
  } else if (op === "fts" || op === "plfts" || op === "wfts") {
    params.push(value);
    expr = `to_tsvector(${col}::text) @@ plainto_tsquery($${params.length})`;
  } else if (OPS[op]) {
    const v = unquote(value).replace(/\*/g, "%");
    if (op === "like" || op === "ilike") {
      params.push(v);
      expr = `${col}::text ${OPS[op]} $${params.length}::text`;
    } else {
      params.push(typed(v, type));
      expr = `${col} ${OPS[op]} $${params.length}${cast}`;
    }
  } else {
    throw new HttpError(400, {
      code: "PGRST100",
      message: `unknown operator ${op}`,
      details: null,
      hint: null,
    });
  }
  return negate ? `NOT (${expr})` : expr;
}

/** `or=(a.eq.1,b.is.null)` / `and=(…)` → SQL. */
function logicSql(kind, raw, params, qualify, table) {
  const inner = raw.replace(/^\(|\)$/s, "");
  const parts = splitTop(inner).map((p) => {
    const m = /^(not\.)?(and|or)\((.*)\)$/s.exec(p);
    if (m) {
      const nested = logicSql(m[2], `(${m[3]})`, params, qualify, table);
      return m[1] ? `NOT ${nested}` : nested;
    }
    const dot = p.indexOf(".");
    return filterSql(p.slice(0, dot), p.slice(dot + 1), params, qualify, table);
  });
  return `(${parts.join(kind === "or" ? " OR " : " AND ")})`;
}

const RESERVED = new Set(["select", "order", "limit", "offset", "on_conflict", "columns"]);

/** The filters of a query string, grouped by embed path ("" for the table itself). */
function parseFilters(search) {
  const groups = new Map();
  const add = (path, f) => groups.set(path, [...(groups.get(path) ?? []), f]);
  for (const [key, value] of search) {
    if (RESERVED.has(key)) continue;
    const m = /^(?:(.+)\.)?(and|or)$/.exec(key);
    if (m) {
      add(m[1] ?? "", { logic: m[2], value });
      continue;
    }
    const idx = key.lastIndexOf(".");
    if (idx > 0) add(key.slice(0, idx), { column: key.slice(idx + 1), value });
    else add("", { column: key, value });
  }
  return groups;
}

function whereSql(filters, params, qualify, table) {
  const parts = (filters ?? []).map((f) =>
    f.logic
      ? logicSql(f.logic, f.value, params, qualify, table)
      : filterSql(f.column, f.value, params, qualify, table),
  );
  return parts.length ? parts.join(" AND ") : "TRUE";
}

function orderSql(raw, qualify) {
  if (!raw) return "";
  const parts = splitTop(raw).map((p) => {
    const [col, ...mods] = p.split(".");
    let s = qualify(col);
    if (mods.includes("desc")) s += " DESC";
    else s += " ASC";
    if (mods.includes("nullsfirst")) s += " NULLS FIRST";
    if (mods.includes("nullslast")) s += " NULLS LAST";
    return s;
  });
  return ` ORDER BY ${parts.join(", ")}`;
}

/** The relationship between two tables (one hop). */
function relation(table, other, hint) {
  const candidates = [
    ...fks
      .filter((f) => f.table === other && f.ftable === table)
      .map((f) => ({ ...f, kind: "many" })),
    ...fks
      .filter((f) => f.table === table && f.ftable === other)
      .map((f) => ({ ...f, kind: "one" })),
  ].filter(
    (f) => !hint || f.name === hint || f.columns.includes(hint) || f.fcolumns.includes(hint),
  );
  if (candidates.length === 0) {
    throw new HttpError(400, {
      code: "PGRST200",
      message: `Could not find a relationship between '${table}' and '${other}' in the schema cache`,
      details: null,
      hint: null,
    });
  }
  return candidates[0];
}

/** `select` list → SQL select expressions and extra WHERE for !inner embeds. */
function buildSelect(table, alias, items, params, filtersByPath, path = "") {
  const exprs = [];
  const inner = [];
  for (const it of items) {
    if (it.kind === "column") {
      if (it.name === "*") exprs.push(`${alias}.*`);
      else {
        let e = `${alias}.${ident(it.name)}`;
        if (it.path)
          e = `${e}${it.path.replace(/->>?([a-zA-Z0-9_]+)/g, (_m, k) => `${_m.startsWith("->>") ? "->>" : "->"}'${k}'`)}`;
        exprs.push(`${e} AS ${ident(it.alias ?? it.name)}`);
      }
      continue;
    }
    const rel = relation(table, it.table, it.hint);
    const sub = `e${exprs.length}_${path.length}`;
    const subPath = path ? `${path}.${it.alias}` : it.alias;
    const nested = buildSelect(it.table, sub, it.select, params, filtersByPath, subPath);
    const join =
      rel.kind === "many"
        ? rel.columns
            .map((c, i) => `${sub}.${ident(c)} = ${alias}.${ident(rel.fcolumns[i])}`)
            .join(" AND ")
        : rel.fcolumns
            .map((c, i) => `${sub}.${ident(c)} = ${alias}.${ident(rel.columns[i])}`)
            .join(" AND ");
    const where = whereSql(
      filtersByPath.get(subPath) ?? filtersByPath.get(it.table),
      params,
      (c) => `${sub}.${ident(c)}`,
      it.table,
    );
    const cond = `${join} AND ${where}${nested.inner.length ? ` AND ${nested.inner.join(" AND ")}` : ""}`;
    const row = `SELECT ${nested.exprs.join(", ")} FROM public.${ident(it.table)} ${sub} WHERE ${cond}`;
    if (rel.kind === "many") {
      exprs.push(
        `COALESCE((SELECT json_agg(row_to_json(x)) FROM (${row}) x), '[]'::json) AS ${ident(it.alias)}`,
      );
    } else {
      exprs.push(`(SELECT row_to_json(x) FROM (${row} LIMIT 1) x) AS ${ident(it.alias)}`);
    }
    if (it.inner)
      inner.push(`EXISTS (SELECT 1 FROM public.${ident(it.table)} ${sub} WHERE ${cond})`);
  }
  return { exprs, inner };
}

/* ---------------- request handling ---------------- */

function prefers(req) {
  const out = {};
  for (const p of String(req.headers.prefer ?? "").split(",")) {
    const [k, v] = p.trim().split("=");
    if (k) out[k] = v ?? true;
  }
  return out;
}

function pgError(e) {
  const code = e.code ?? "";
  const status =
    code === "42501"
      ? 403
      : code === "23505" || code === "23503" || code === "23514" || code === "23502"
        ? 409
        : code === "42P01" || code === "42883"
          ? 404
          : code === "PGRST116"
            ? 406
            : code === "P0002"
              ? 404
              : 400;
  return new HttpError(status, {
    code,
    message: e.message ?? String(e),
    details: e.detail ?? null,
    hint: e.hint ?? null,
  });
}

async function readBody(req) {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  return Buffer.concat(chunks).toString();
}

async function handle(req, res) {
  const url = new URL(req.url, `http://${req.headers.host ?? "localhost"}`);
  const claims = verifyJwt(String(req.headers.authorization ?? "").replace(/^Bearer\s+/i, ""));
  const role = claims?.role ?? ANON_ROLE;
  const method = req.method === "HEAD" ? "GET" : req.method;
  const head = req.method === "HEAD";
  const body = ["POST", "PATCH", "PUT"].includes(method) ? await readBody(req) : "";
  const pref = prefers(req);
  const single = /vnd\.pgrst\.object\+json/.test(req.headers.accept ?? "");
  const name = decodeURIComponent(url.pathname.replace(/^\/+/, ""));

  const result = await sql.begin(async (tx) => {
    await tx.unsafe(`SELECT set_config('role', $1, true)`, [role]);
    const c = claims ?? { role };
    await tx.unsafe(`SELECT set_config('request.jwt.claims', $1, true)`, [JSON.stringify(c)]);
    await tx.unsafe(`SELECT set_config('request.jwt.claim.sub', $1, true)`, [c.sub ?? ""]);
    await tx.unsafe(`SELECT set_config('request.jwt.claim.role', $1, true)`, [c.role ?? role]);
    await tx.unsafe(`SELECT set_config('request.jwt.claim.email', $1, true)`, [c.email ?? ""]);
    if (name.startsWith("rpc/")) return rpc(tx, name.slice(4), method, url, body, pref);
    if (method === "GET") return select(tx, name, url, pref, single);
    if (method === "POST") return insert(tx, name, url, body, pref, single);
    if (method === "PATCH") return update(tx, name, url, body, pref, single);
    if (method === "DELETE") return remove(tx, name, url, pref, single);
    throw new HttpError(405, {
      code: "PGRST",
      message: "method not allowed",
      details: null,
      hint: null,
    });
  });

  const headers = { "content-type": "application/json; charset=utf-8", ...result.headers };
  if (head) {
    res.writeHead(result.status, headers);
    return res.end();
  }
  const text = result.body === undefined ? "" : JSON.stringify(result.body);
  res.writeHead(result.status, headers);
  res.end(text);
}

function pick(rows, single, countTotal, offset) {
  if (single) {
    if (rows.length !== 1) {
      throw new HttpError(406, {
        code: "PGRST116",
        message: "JSON object requested, multiple (or no) rows returned",
        details: `The result contains ${rows.length} rows`,
        hint: null,
      });
    }
  }
  const headers = {};
  const n = rows.length;
  const total = countTotal ?? "*";
  headers["content-range"] = n === 0 ? `*/${total}` : `${offset}-${offset + n - 1}/${total}`;
  return { body: single ? rows[0] : rows, headers };
}

async function select(tx, table, url, pref, single) {
  const params = [];
  const items = parseSelect(url.searchParams.get("select"));
  const filters = parseFilters(url.searchParams);
  const q = (c) => `t.${ident(c)}`;
  const { exprs, inner } = buildSelect(table, "t", items, params, filters);
  let where = whereSql(filters.get(""), params, q, table);
  if (inner.length) where += ` AND ${inner.join(" AND ")}`;
  const order = orderSql(url.searchParams.get("order"), q);
  let limit = url.searchParams.get("limit");
  let offset = Number(url.searchParams.get("offset") ?? 0);
  const range =
    /^(\d+)-(\d+)?$/.exec(url.searchParams.get("range") ?? "") ||
    /^(?:items=)?(\d+)-(\d+)?$/.exec(String(url.headers?.range ?? ""));
  if (range) {
    offset = Number(range[1]);
    if (range[2] !== undefined) limit = String(Number(range[2]) - offset + 1);
  }
  const from = `FROM public.${ident(table)} t WHERE ${where}`;
  const rows = await tx
    .unsafe(
      `SELECT ${exprs.join(", ")} ${from}${order}${limit ? ` LIMIT ${Number(limit)}` : ""}${offset ? ` OFFSET ${offset}` : ""}`,
      params,
    )
    .catch((e) => {
      throw pgError(e);
    });
  let total = null;
  if (pref.count === "exact" || pref.count === "planned" || pref.count === "estimated") {
    const [{ n }] = await tx.unsafe(`SELECT count(*)::int AS n ${from}`, params).catch((e) => {
      throw pgError(e);
    });
    total = n;
  }
  const out = pick(
    rows.map((r) => ({ ...r })),
    single,
    total,
    offset,
  );
  return { status: 200, ...out };
}

function returning(url, pref) {
  if (pref.return !== "representation") return null;
  return parseSelect(url.searchParams.get("select"));
}

async function insert(tx, table, url, body, pref, single) {
  const data = body ? JSON.parse(body) : {};
  const rows = Array.isArray(data) ? data : [data];
  if (rows.length === 0)
    return { status: 201, body: pref.return === "representation" ? [] : undefined, headers: {} };
  const columns = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const params = [];
  const values = rows.map(
    (r) =>
      `(${columns
        .map((c) => {
          if (!(c in r)) return "DEFAULT";
          const type = colType(table, c);
          params.push(typed(r[c], type));
          return `$${params.length}::${type}`;
        })
        .join(", ")})`,
  );
  let conflict = "";
  if (pref.resolution === "merge-duplicates" || pref.resolution === "ignore-duplicates") {
    const target = url.searchParams.get("on_conflict");
    const targetSql = target
      ? `(${target
          .split(",")
          .map((c) => ident(c.trim()))
          .join(", ")})`
      : "";
    conflict =
      pref.resolution === "ignore-duplicates"
        ? ` ON CONFLICT ${targetSql} DO NOTHING`
        : ` ON CONFLICT ${targetSql} DO UPDATE SET ${columns.map((c) => `${ident(c)} = EXCLUDED.${ident(c)}`).join(", ")}`;
  }
  const ret = returning(url, pref);
  const q = `INSERT INTO public.${ident(table)} ${columns.length ? `(${columns.map(ident).join(", ")})` : "DEFAULT"} ${
    columns.length ? `VALUES ${values.join(", ")}` : "VALUES"
  }${conflict}${ret ? ` RETURNING ${retExprs(table, ret)}` : ""}`;
  const out = await tx.unsafe(q, params).catch((e) => {
    throw pgError(e);
  });
  if (!ret) return { status: 201, body: undefined, headers: {} };
  return {
    status: 201,
    ...pick(
      out.map((r) => ({ ...r })),
      single,
      null,
      0,
    ),
  };
}

/** RETURNING for plain columns only (embeds are not needed for writes here). */
function retExprs(table, items) {
  return (
    items
      .filter((i) => i.kind === "column")
      .map((i) => (i.name === "*" ? "*" : `${ident(i.name)} AS ${ident(i.alias ?? i.name)}`))
      .join(", ") || "*"
  );
}

async function update(tx, table, url, body, pref, single) {
  const data = JSON.parse(body || "{}");
  const params = [];
  const sets = Object.entries(data).map(([k, v]) => {
    const type = colType(table, k);
    params.push(typed(v, type));
    return `${ident(k)} = $${params.length}::${type}`;
  });
  const filters = parseFilters(url.searchParams);
  const where = whereSql(filters.get(""), params, (c) => ident(c), table);
  const ret = returning(url, pref);
  if (sets.length === 0) return { status: 204, body: undefined, headers: {} };
  const out = await tx
    .unsafe(
      `UPDATE public.${ident(table)} SET ${sets.join(", ")} WHERE ${where}${ret ? ` RETURNING ${retExprs(table, ret)}` : ""}`,
      params,
    )
    .catch((e) => {
      throw pgError(e);
    });
  if (!ret) return { status: 204, body: undefined, headers: {} };
  return {
    status: 200,
    ...pick(
      out.map((r) => ({ ...r })),
      single,
      null,
      0,
    ),
  };
}

async function remove(tx, table, url, pref, single) {
  const params = [];
  const filters = parseFilters(url.searchParams);
  const where = whereSql(filters.get(""), params, (c) => ident(c), table);
  const ret = returning(url, pref);
  const out = await tx
    .unsafe(
      `DELETE FROM public.${ident(table)} WHERE ${where}${ret ? ` RETURNING ${retExprs(table, ret)}` : ""}`,
      params,
    )
    .catch((e) => {
      throw pgError(e);
    });
  if (!ret) return { status: 204, body: undefined, headers: {} };
  return {
    status: 200,
    ...pick(
      out.map((r) => ({ ...r })),
      single,
      null,
      0,
    ),
  };
}

async function rpc(tx, fn, method, url, body, pref) {
  const sigs = fns.get(fn);
  if (!sigs) {
    throw new HttpError(404, {
      code: "PGRST202",
      message: `Could not find the function public.${fn} in the schema cache`,
      details: null,
      hint: null,
    });
  }
  let args = {};
  if (method === "GET") {
    for (const [k, v] of url.searchParams) if (!RESERVED.has(k)) args[k] = v;
  } else if (body) args = JSON.parse(body);
  // The signature whose named arguments cover the call.
  const sig =
    sigs.find((s) => Object.keys(args).every((k) => s.args.some((a) => a.name === k))) ?? sigs[0];
  const params = [];
  const parts = [];
  for (const [k, v] of Object.entries(args)) {
    const a = sig.args.find((x) => x.name === k);
    const type = a?.type ?? "text";
    let ph;
    if (/\[\]$/.test(type)) {
      // Arrays travel as JSON and become a typed array in SQL.
      if (v === null || v === undefined) ph = `NULL::${type}`;
      else {
        params.push(Array.isArray(v) ? v : typeof v === "string" ? JSON.parse(v) : v);
        ph = `(SELECT COALESCE(array_agg(x.value::${type.slice(0, -2)}), '{}')::${type} FROM jsonb_array_elements_text($${params.length}::jsonb) x)`;
      }
    } else {
      params.push(typed(v, type));
      ph = `$${params.length}::${type}`;
    }
    parts.push(`${ident(k)} := ${ph}`);
  }
  const call = `public.${ident(fn)}(${parts.join(", ")})`;
  if (sig.composite) {
    // A set of rows takes ?order=, ?limit= and ?offset= as a table does
    // (PostgREST applies them to the function's result).
    const order = orderSql(url.searchParams.get("order"), (c) => `r.${ident(c)}`);
    const limit = url.searchParams.get("limit");
    const offset = Number(url.searchParams.get("offset") ?? 0);
    const rows = await tx
      .unsafe(
        `SELECT * FROM ${call} r${order}${limit ? ` LIMIT ${Number(limit)}` : ""}${offset ? ` OFFSET ${offset}` : ""}`,
        params,
      )
      .catch((e) => {
        throw pgError(e);
      });
    const list = rows.map((r) => ({ ...r }));
    const headers = {};
    if (pref.count === "exact")
      headers["content-range"] = list.length ? `0-${list.length - 1}/${list.length}` : "*/0";
    return { status: 200, body: list, headers };
  }
  const [row] = await tx.unsafe(`SELECT ${call} AS v`, params).catch((e) => {
    throw pgError(e);
  });
  if (/^void$/i.test(sig.rettype)) return { status: 204, body: undefined, headers: {} };
  return { status: 200, body: row.v === undefined ? null : row.v, headers: {} };
}

/* ---------------- server ---------------- */

await loadSchema();
createServer(async (req, res) => {
  try {
    if (req.url === "/" && req.method === "GET") {
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ info: { title: "postgrest-lite" } }));
    }
    await handle(req, res);
  } catch (e) {
    const err = e instanceof HttpError ? e : pgError(e);
    if (!(e instanceof HttpError) && !e.code) console.error(req.method, req.url, e);
    res.writeHead(err.status, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(err.body));
  }
}).listen(PORT, HOST, () => console.log(`postgrest-lite on http://${HOST}:${PORT}`));
