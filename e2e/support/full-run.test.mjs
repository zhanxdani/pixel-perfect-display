// node --test e2e/support/full-run.test.mjs — when the full run is due and what it reports (full-run.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import { due, history, mergedIn, partsOf, report } from "./full-run.mjs";

const run = (conclusion, sha, more = {}) => ({
  head_branch: "main",
  display_title: "Full run",
  status: conclusion ? "completed" : "in_progress",
  conclusion,
  head_sha: sha,
  ...more,
});

test("the runs on main: the last finished one, the last green one, one on its way", () => {
  assert.deepEqual(history([]), { running: false, last: null, green: null });
  assert.deepEqual(history([run("failure", "c"), run("success", "b"), run("success", "a")]), {
    running: false,
    last: { sha: "c", green: false },
    green: "b",
  });
  assert.equal(history([run(null, "d"), run("success", "b")]).running, true);
  assert.equal(history([run(null, "d", { status: "queued" })]).running, true);
  // A cancelled run finished nothing; a run out of time is a red one.
  assert.deepEqual(history([run("cancelled", "d"), run("success", "b")]).last, {
    sha: "b",
    green: true,
  });
  assert.deepEqual(history([run("timed_out", "d"), run("success", "b")]).last, {
    sha: "d",
    green: false,
  });
});

test("a run of WebKit alone, or on a branch, is not a full run of main", () => {
  const runs = [
    run("success", "d", { display_title: "WebKit only" }),
    run("success", "c", { head_branch: "claude/x" }),
    run(null, "e", { head_branch: "claude/x" }),
    run("failure", "b"),
  ];
  assert.deepEqual(history(runs), {
    running: false,
    last: { sha: "b", green: false },
    green: null,
  });
});

const state = (more) => ({
  running: false,
  last: { green: true },
  sinceGreen: 0,
  sinceLast: 0,
  oldestHours: 0,
  every: 5,
  maxDays: 3,
  ...more,
});

test("due after every N merged pull requests", () => {
  assert.equal(due(state({ sinceGreen: 0 })).due, false);
  assert.equal(due(state({ sinceGreen: 4, sinceLast: 4, oldestHours: 10 })).due, false);
  assert.equal(due(state({ sinceGreen: 5, sinceLast: 5, oldestHours: 10 })).due, true);
  assert.equal(due(state({ sinceGreen: 2, sinceLast: 2, oldestHours: 1, every: 2 })).due, true);
});

test("due when a merge has waited long enough", () => {
  assert.equal(due(state({ sinceGreen: 1, sinceLast: 1, oldestHours: 71 })).due, false);
  assert.equal(due(state({ sinceGreen: 1, sinceLast: 1, oldestHours: 72 })).due, true);
  assert.equal(due(state({ sinceGreen: 1, sinceLast: 1, oldestHours: 25, maxDays: 1 })).due, true);
  // Nothing merged: nothing waits, however long ago the last run was.
  assert.equal(due(state({ sinceGreen: 0, oldestHours: 0 })).due, false);
});

test("never two at once; the first one at once", () => {
  assert.equal(due(state({ running: true, sinceGreen: 9, sinceLast: 9 })).due, false);
  assert.equal(due(state({ last: null })).due, true);
});

test("after a red run: again when something was merged, not before", () => {
  const red = { last: { green: false } };
  assert.equal(due(state({ ...red, sinceGreen: 6, sinceLast: 0 })).due, false);
  assert.equal(due(state({ ...red, sinceGreen: 7, sinceLast: 1 })).due, true);
  assert.match(due(state({ ...red, sinceGreen: 7, sinceLast: 1 })).reason, /red .* 1 merged since/);
});

test("the parts of a job as one result", () => {
  const out = {
    done_1: "yes",
    failed_1: "",
    flaky_1: "b.spec.ts",
    done_2: "yes",
    failed_2: "c.spec.ts a.spec.ts",
    flaky_2: "",
  };
  assert.deepEqual(partsOf("failure", out), {
    ok: false,
    failed: ["a.spec.ts", "c.spec.ts"],
    flaky: ["b.spec.ts"],
    broken: false,
  });
  assert.deepEqual(partsOf("success", { done_1: "yes", failed_1: "", flaky_1: "" }), {
    ok: true,
    failed: [],
    flaky: [],
    broken: false,
  });
  // Red with no spec to name: it did not get to its end.
  assert.equal(partsOf("cancelled", { done_1: "yes", failed_1: "", flaky_1: "" }).broken, true);
  assert.equal(partsOf("failure", {}).broken, true);
});

test("the pull requests between two runs, from the messages of the commits", () => {
  const commit = (message, parents = 1) => ({
    commit: { message },
    parents: Array(parents).fill({}),
  });
  assert.deepEqual(
    mergedIn([
      commit("A fix inside the branch"),
      commit("Merge pull request #281 from x/y\n\nМагазин: отзывы", 2),
      commit("Merge branch 'main' into x/y", 2),
      commit("Батл областей на виду (#283)"),
      commit("Merge pull request #282 from x/z", 2),
    ]),
    [
      { number: 281, title: "Магазин: отзывы" },
      { number: 282, title: "" },
      { number: 283, title: "Батл областей на виду" },
    ],
  );
});

const green = { ok: true, failed: [], flaky: [], broken: false };
const facts = (more) => ({
  sha: "0123456789abcdef",
  url: "https://github.com/o/r/actions/runs/1",
  green: "fedcba9876543210",
  chromium: green,
  webkit: green,
  merged: [],
  ...more,
});

test("a green run: one line, and the flaky specs apart", () => {
  const r = report(facts({ webkit: { ...green, flaky: ["app-mode.spec.ts"] } }));
  assert.equal(r.red, false);
  assert.match(r.body, /^Зелёный прогон на коммите `0123456`/);
  assert.match(r.flaky, /WebKit — `app-mode\.spec\.ts`/);
  assert.equal(report(facts({})).flaky, null);
});

test("a red run: what failed, where, and what was merged since the last green one", () => {
  const r = report(
    facts({
      chromium: {
        ok: false,
        failed: ["shop.spec.ts", "xp-admin.spec.ts"],
        flaky: ["mvp.spec.ts"],
        broken: false,
      },
      webkit: { ok: false, failed: [], flaky: [], broken: true },
      merged: [
        { number: 281, title: "Магазин: отзывы" },
        { number: 282, title: "" },
      ],
    }),
  );
  assert.equal(r.red, true);
  assert.match(r.body, /упали в Chromium: `shop\.spec\.ts`, `xp-admin\.spec\.ts`/);
  assert.match(r.body, /не дошёл до конца[^\n]*: WebKit/);
  assert.doesNotMatch(r.body, /упали в WebKit/);
  assert.match(r.body, /прошли только со второй попытки: Chromium — `mvp\.spec\.ts`/);
  assert.match(
    r.body,
    /С прошлого зелёного прогона \(`fedcba9`\) слиты: #281 «Магазин: отзывы», #282\./,
  );
  assert.match(r.body, /docs\/testing\.md, «Красный контрольный прогон»/);
});

test("a red run on a branch names the branch and asks for no issue", () => {
  const r = report(
    facts({
      branch: "claude/shop",
      green: null,
      merged: [],
      chromium: { ok: false, failed: ["shop.spec.ts"], flaky: [], broken: false },
    }),
  );
  assert.equal(r.red, true);
  assert.match(r.body, /на ветке `claude\/shop` не прошёл/);
  assert.match(r.body, /упали в Chromium: `shop\.spec\.ts`/);
  assert.doesNotMatch(r.body, /Что делать|слиты/);
});
