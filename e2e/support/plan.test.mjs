// node --test e2e/support/plan.test.mjs — what a run of «Checks» does with the e2e specs (plan.mjs).
import assert from "node:assert/strict";
import { test } from "node:test";
import { plan, summary } from "./plan.mjs";

const some = () => ({
  mode: "some",
  specs: ["mvp.spec.ts", "shop.spec.ts"],
  why: [
    { file: "src/lib/shop.ts", verdict: "some", notes: ["by name"], specs: ["shop.spec.ts"] },
    { file: "docs/shop.md", verdict: "none", notes: [], specs: [] },
  ],
});
const none = () => ({ mode: "none", specs: [], why: [] });
const all = () => ({
  mode: "all",
  specs: ["a.spec.ts"],
  why: [{ file: "e2e/run.sh", verdict: "all", notes: ["every spec stands on it"], specs: [] }],
});
const never = () => assert.fail("the change is not read when the facts decide");
const pull = (more = {}) => ({
  event: "pull_request",
  draft: false,
  headRef: "x",
  labels: [],
  ...more,
});

test("a ready pull request runs the specs its change calls for", () => {
  const p = plan(pull(), some);
  assert.equal(p.run, true);
  assert.equal(p.mode, "some");
  assert.deepEqual(p.specs, ["mvp.spec.ts", "shop.spec.ts"]);
});

test("a draft runs none, and says what it will run", () => {
  const p = plan(pull({ draft: true }), some);
  assert.equal(p.run, false);
  assert.equal(p.mode, "some");
  assert.match(summary(p, 101, 0), /not run — the pull request is a draft/);
  assert.match(summary(p, 101, 0), /it runs 2 of 101 specs/);
});

test("documentation alone runs none", () => {
  const p = plan(pull(), none);
  assert.equal(p.run, false);
  assert.match(summary(p, 101, 0), /no spec can see this change/);
});

test("a change nothing places runs every spec", () => {
  const p = plan(pull(), all);
  assert.equal(p.run, true);
  assert.equal(p.specs, null);
  assert.match(summary(p, 101, 4), /101 of 101 specs, 4 parts/);
});

test("a run by hand, a batch branch and the label run every spec without reading the change", () => {
  for (const facts of [
    { event: "workflow_dispatch" },
    pull({ headRef: "batch/gamification" }),
    pull({ labels: ["bug", "full-e2e"] }),
  ]) {
    const p = plan(facts, never);
    assert.equal(p.mode, "all");
    assert.equal(p.run, true);
    assert.equal(p.specs, null);
  }
  assert.equal(plan(pull({ headRef: "claude/batch/x" }), some).mode, "some");
});

test("a draft with the label still waits to be marked ready", () => {
  const p = plan(pull({ draft: true, labels: ["full-e2e"] }), never);
  assert.equal(p.run, false);
  assert.match(summary(p, 101, 0), /it runs 101 of 101 specs/);
});

test("the summary names the files that decided, not the ones that run nothing", () => {
  const text = summary(plan(pull(), some), 101, 1);
  assert.match(text, /2 of 101 specs, 1 part — the change itself/);
  assert.match(text, /\| `src\/lib\/shop\.ts` \| 1 \| by name \|/);
  assert.doesNotMatch(text, /docs\/shop\.md/);
  assert.match(text, /`mvp\.spec\.ts` `shop\.spec\.ts`/);
});
