// node --test e2e/support/impact.test.mjs — which specs a pull request runs (impact.mjs).
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import {
  changedExports,
  globToRegExp,
  literalsIn,
  opens,
  partsOf,
  pathsIn,
  routeSegments,
  rulesOf,
  select,
  sqlFunctions,
  survey,
} from "./impact.mjs";

test("a path names the parts of the site, not the folders every file is in", () => {
  assert.deepEqual([...partsOf("src/lib/shopCabinet.ts")], ["shop", "cabinet"]);
  assert.deepEqual([...partsOf("src/components/xp/XpShare.tsx")], ["xp", "share"]);
  assert.deepEqual([...partsOf("src/routes/en.account.xp.claims.tsx")], ["xp", "claim"]);
  assert.deepEqual(
    [...partsOf("supabase/migrations/20261207150000_cc_xp_rewards.sql")],
    ["xp", "reward"],
  );
  assert.deepEqual([...partsOf("tour-wizard-i18n.spec.ts")], ["tour", "wizard", "i18n"]);
  // A plural and its singular are one word; «components» names nothing.
  assert.deepEqual([...partsOf("src/lib/tours.ts")], ["tour"]);
  assert.deepEqual([...partsOf("xp-components.spec.ts")], ["xp"]);
  assert.deepEqual([...partsOf("src/components/SiteHeader.tsx")], ["site", "header"]);
});

test("a route file is a path", () => {
  assert.deepEqual(routeSegments("src/routes/index.tsx"), []);
  assert.deepEqual(routeSegments("src/routes/en.tours.$slug.tsx"), ["en", "tours", "$"]);
  assert.deepEqual(routeSegments("src/routes/organizer._cabinet.bookings.tsx"), [
    "organizer",
    "bookings",
  ]);
  assert.deepEqual(routeSegments("src/routes/sitemap[.]xml.tsx"), ["sitemap.xml"]);
  assert.equal(routeSegments("src/routes/__root.tsx"), null);
});

test("the paths a spec names, and the pages they open", () => {
  const paths = pathsIn(
    'await open(page, "/admin/shop"); await open(page, `/tours/${slug}`); ' +
      "await expect(page).toHaveURL(/\\/account\\/bookings/); fetch(`/${lang}`);",
  );
  const keys = paths.map((p) => `${p.segments.join("/")}${p.open ? "/*" : ""}`).sort();
  assert.deepEqual(keys, ["account/bookings/*", "admin/shop", "tours/*"]);
  const shop = { segments: ["admin", "shop"], open: false };
  assert.ok(opens(shop, ["admin", "shop"]));
  assert.ok(!opens(shop, ["admin"]), "a layout above the page is not the page");
  assert.ok(!opens(shop, ["admin", "shop", "$"]));
  const tours = { segments: ["tours"], open: true };
  assert.ok(opens(tours, ["tours", "$"]));
  assert.ok(opens(tours, ["tours", "$", "edit"]));
  assert.ok(!opens(tours, ["shop", "$"]));
});

test("the texts of a line a spec could look for", () => {
  const found = literalsIn([
    '  save: "Сохранить",',
    "  raise exception 'not_allowed';",
    '  <Link to="/shop/sell" className="flex gap-2">Продать</Link>',
    'import { rpc } from "@/lib/rpc";',
    "): Promise<Row[]> => rpc<Row[]>(name);",
    '  const kind = "tour";',
  ]);
  assert.deepEqual(
    [...found].sort(),
    ["/shop/sell", "flex gap-2", "not_allowed", "Продать", "Сохранить"].sort(),
  );
});

test("the functions a migration defines", () => {
  const sql = `
    -- create function public.not_this(
    create or replace function public.shop_item_card(p_id uuid) returns jsonb as $$ begin end $$;
    drop function if exists public.shop_old(uuid);
    create table public.shop_items (id uuid);
  `;
  assert.deepEqual([...sqlFunctions(sql)], ["shop_item_card", "shop_old"]);
});

test("what changed in a helper file: the functions, or more than them", () => {
  const before = [
    'import { a } from "x";',
    "const URL = 1;",
    "export function one() {\n  return 1;\n}",
    "export async function two() {\n  return 2;\n}",
  ].join("\n");
  const body = before.replace("return 2", "return 22");
  assert.deepEqual(changedExports(before, body), { names: ["two"], rest: false });
  const added = `${before}\nexport const three = () => 3;`;
  assert.deepEqual(changedExports(before, added), { names: ["three"], rest: false });
  const imported = before.replace(
    'import { a } from "x";',
    'import { a } from "x";\nimport { b } from "y";',
  );
  assert.deepEqual(changedExports(before, imported), { names: [], rest: false });
  assert.equal(changedExports(before, before.replace("URL = 1", "URL = 2")).rest, true);
});

test("globs of impact.json", () => {
  assert.ok(globToRegExp("**/*.md").test("docs/shop.md"));
  assert.ok(globToRegExp("**/*.md").test("README.md"));
  assert.ok(globToRegExp("e2e/db/**").test("e2e/db/seed.sql"));
  assert.ok(
    globToRegExp("supabase/functions/*/templates.ts").test(
      "supabase/functions/telegram-notify/templates.ts",
    ),
  );
  assert.ok(!globToRegExp("src/i18n/*.ts").test("src/i18n/legal/ru.ts"));
});

// A small site: two parts, a page each, a migration, an Edge Function.
function world() {
  const root = mkdtempSync(join(tmpdir(), "impact-"));
  const put = (file, text) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), text);
  };
  put("src/routes/shop.tsx", "");
  put("src/routes/shop.sell.tsx", "");
  put("src/routes/index.tsx", "");
  put("src/lib/shop.ts", 'export const card = () => rpc("shop_item_card");');
  put("src/lib/rpc.ts", "");
  put(
    "e2e/support/helpers.ts",
    'export async function signIn(page) {\n  await page.goto("/login");\n  await page.getByText("Войти").click();\n}\n' +
      "export function runNotify() {\n  return fetch(`${URL}/functions/v1/telegram-notify`);\n}\n",
  );
  put(
    "e2e/shop.spec.ts",
    'test("x", async ({ page }) => { await signIn(page); await open(page, "/shop/sell"); await expect(page.getByText("В корзину")).toBeVisible(); });',
  );
  put(
    "e2e/shop-reviews.spec.ts",
    'test("x", async () => { await rpcAs(u, "shop_review_add"); await runNotify(); });',
  );
  put(
    "e2e/xp-share.spec.ts",
    'test("x", async ({ page }) => { await signIn(page); await open(page, "/"); });',
  );
  put("e2e/mvp.spec.ts", 'test("x", async ({ page }) => { await signIn(page); });');
  put("e2e/smoke.spec.ts", "");
  put(
    "supabase/migrations/20260101000000_cc_shop_reviews.sql",
    "create or replace function public.shop_review_add() returns void as $$ $$;",
  );
  put(
    "supabase/migrations/20260102000000_cc_ops_internal.sql",
    "create or replace function public.ops_tick() returns void as $$ $$;",
  );
  put(
    "supabase/migrations/20260103000000_cc_card_text.sql",
    "create or replace function public.shop_item_card() returns void as $$ $$;",
  );
  return survey(root);
}
const rules = {
  always: ["mvp.spec.ts"],
  shell: ["smoke.spec.ts"],
  fewSpecs: 2,
  texts: ["src/i18n/*.ts"],
  none: ["**/*.md", "src/routeTree.gen.ts"],
  all: ["package.json", "e2e/run.sh"],
  specs: { "public/sw.js": ["xp-*.spec.ts"] },
};
const change = (file, more = {}) => ({
  file,
  removed: [],
  added: [],
  before: null,
  after: null,
  ...more,
});
const run = (...changes) => select(changes, world(), rules);

test("documentation alone runs nothing", () => {
  assert.deepEqual(run(change("docs/shop.md"), change("src/routeTree.gen.ts")).mode, "none");
});

test("what every spec stands on runs them all", () => {
  const r = run(change("e2e/run.sh"), change("src/lib/shop.ts"));
  assert.equal(r.mode, "all");
  assert.equal(r.specs.length, 5);
});

test("a path nothing knows runs them all", () => {
  assert.equal(run(change("some/new/thing.bin")).mode, "all");
});

test("a changed spec runs, and the main path with it", () => {
  assert.deepEqual(run(change("e2e/xp-share.spec.ts")).specs, ["mvp.spec.ts", "xp-share.spec.ts"]);
});

test("a file of a part of the site runs the specs of that part: the most specific ones", () => {
  assert.deepEqual(run(change("src/lib/shop.ts")).specs, [
    "mvp.spec.ts",
    "shop-reviews.spec.ts",
    "shop.spec.ts",
  ]);
  assert.deepEqual(run(change("src/components/shop/ShopReviews.tsx")).specs, [
    "mvp.spec.ts",
    "shop-reviews.spec.ts",
  ]);
});

test("a file with no spec of its own runs the specs of the site's frame", () => {
  assert.deepEqual(run(change("src/components/SiteHeader.tsx")).specs, [
    "mvp.spec.ts",
    "smoke.spec.ts",
  ]);
});

test("a route file runs the specs that open its page", () => {
  const r = run(change("src/routes/shop.sell.tsx"));
  assert.ok(r.why[0].notes.some((n) => n.startsWith("open this page")));
  assert.ok(r.specs.includes("shop.spec.ts"));
});

test("a text taken away runs the specs that look for it; one in many specs is the frame's", () => {
  const texts = (removed, added = []) => run(change("src/i18n/ru.ts", { removed, added })).specs;
  assert.deepEqual(texts(['  cart: "В корзину",'], ['  cart: "Купить",']), [
    "mvp.spec.ts",
    "shop.spec.ts",
  ]);
  // The text is still there: only the line changed.
  assert.deepEqual(texts(['  cart: "В корзину",'], ['  cart: "В корзину", // 1']), []);
  // New keys take nothing away.
  assert.deepEqual(texts([], ['  fresh: "Новое",']), []);
  // «Войти» is in the helper three specs of five call (fewSpecs: 2): the frame.
  assert.deepEqual(texts(['  login: "Войти",'], ['  login: "Вход",']), [
    "mvp.spec.ts",
    "smoke.spec.ts",
  ]);
});

test("a migration runs the specs that call its functions and the specs of the code that calls them", () => {
  const reviews = run(change("supabase/migrations/20260101000000_cc_shop_reviews.sql"));
  assert.deepEqual(reviews.specs, ["mvp.spec.ts", "shop-reviews.spec.ts"]);
  // card_text names no part; src/lib/shop.ts calls its function.
  const card = run(change("supabase/migrations/20260103000000_cc_card_text.sql"));
  assert.deepEqual(card.specs, ["mvp.spec.ts", "shop-reviews.spec.ts", "shop.spec.ts"]);
  // Nobody is seen to use it: everything.
  assert.equal(run(change("supabase/migrations/20260102000000_cc_ops_internal.sql")).mode, "all");
});

test("an Edge Function runs the specs that run it", () => {
  const r = run(change("supabase/functions/telegram-notify/index.ts"));
  assert.deepEqual(r.specs, ["mvp.spec.ts", "shop-reviews.spec.ts"]);
  assert.equal(run(change("supabase/functions/unknown-fn/index.ts")).mode, "all");
});

test("a helper runs the specs that call what changed in it", () => {
  const before =
    'export async function signIn(page) {\n  await page.goto("/login");\n}\n' +
    "export function runNotify() {\n  return 1;\n}\n";
  const after = before.replace("return 1", "return 2");
  const r = run(change("e2e/support/helpers.ts", { before, after }));
  assert.deepEqual(r.specs, ["mvp.spec.ts", "shop-reviews.spec.ts"]);
  const header = run(
    change("e2e/support/helpers.ts", {
      before: `const A = 1;\n${before}`,
      after: `const A = 2;\n${before}`,
    }),
  );
  assert.equal(header.mode, "all");
});

test("impact.json: the listed specs", () => {
  assert.deepEqual(run(change("public/sw.js")).specs, ["mvp.spec.ts", "xp-share.spec.ts"]);
});

// The repository itself.
test("impact.json names specs that exist", () => {
  const rules = rulesOf();
  const specs = survey().specs;
  for (const s of [...rules.always, ...rules.shell]) assert.ok(specs.has(s), `${s} is not a spec`);
  for (const globs of Object.values(rules.specs))
    for (const g of globs)
      assert.ok(
        [...specs.keys()].some((s) => globToRegExp(g).test(s)),
        `«${g}» matches no spec`,
      );
});

test("the stand outside e2e/ runs every spec; the rest of the runner's set runs none", () => {
  const rules = rulesOf();
  const site = survey();
  const mode = (file) => select([change(file)], site, rules).mode;
  for (const file of [
    ".github/workflows/checks.yml",
    ".github/actions/e2e/action.yml",
    // The database of a job on the project's own runner (docs/testing.md, «Свой раннер»).
    ".github/runner/postgres.sh",
  ])
    assert.equal(mode(file), "all", file);
  // In the image: it changes nothing until the owner builds the image again.
  for (const file of [".github/runner/Dockerfile", ".github/runner/job-started.sh"])
    assert.equal(mode(file), "none", file);
});

test("every spec of the suite is of a part of the site", () => {
  for (const [name, spec] of survey().specs)
    assert.ok(spec.parts.size > 0, `${name}: its name says nothing the selection can use`);
});
