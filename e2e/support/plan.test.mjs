// node --test e2e/support/plan.test.mjs — what a run of «Checks» does with the e2e specs (plan.mjs).
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { onlyUpdated, plan, summary } from "./plan.mjs";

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

test("«SQL tests»: for what the job reads and for a path nothing places", () => {
  const database = (f) => f.startsWith("supabase/migrations/");
  const change =
    (...why) =>
    () => ({ mode: "some", specs: ["mvp.spec.ts"], why });
  const file = (name, more = {}) => ({
    file: name,
    verdict: "some",
    notes: [],
    specs: [],
    ...more,
  });
  assert.equal(plan(pull({ database }), change(file("src/lib/shop.ts"))).sql, false);
  assert.equal(plan(pull({ database, draft: true }), change(file("src/lib/shop.ts"))).sql, false);
  assert.equal(
    plan(pull({ database }), change(file("src/a.ts"), file("supabase/migrations/1_cc_a.sql"))).sql,
    true,
  );
  assert.equal(plan(pull({ database }), change(file("new/thing", { unknown: true }))).sql, true);
  // A run that reads no change runs every check.
  assert.equal(plan({ event: "workflow_dispatch", database }, never).sql, true);
  assert.equal(plan(pull({ database, labels: ["full-e2e"] }), never).sql, true);
  // Without the rule the job runs.
  assert.equal(plan(pull(), change(file("src/lib/shop.ts"))).sql, true);
  assert.match(
    summary(plan(pull({ database }), change(file("src/lib/shop.ts"))), 101, 1),
    /«SQL tests»: not run/,
  );
});

test("a push that only brought the base branch in does not run the specs again", () => {
  const updated = () => "0123456789abcdef0123456789abcdef01234567";
  const p = plan(pull({ updated }), some);
  assert.equal(p.run, false);
  assert.equal(p.carried, "0123456789abcdef0123456789abcdef01234567");
  const text = summary(p, 101, 0);
  assert.match(text, /not run again — this push only brought the base branch in/);
  assert.match(text, /The 2 of 101 specs of this pull request passed on `0123456`/);
  // Every spec of the suite, when that is what the change runs.
  assert.equal(plan(pull({ updated }), all).run, false);
  // Another push: the specs run.
  assert.equal(plan(pull({ updated: () => null }), some).run, true);
});

test("the update is not asked about when the answer would change nothing", () => {
  const updated = () => assert.fail("not asked");
  assert.equal(plan(pull({ updated, draft: true }), some).run, false);
  assert.equal(plan(pull({ updated }), none).run, false);
  // «Every spec» by the label or the branch is every spec after an update too.
  assert.equal(plan(pull({ updated, labels: ["full-e2e"] }), never).run, true);
  assert.equal(plan(pull({ updated, headRef: "batch/x" }), never).run, true);
});

test("onlyUpdated: a merge of the base branch as git makes it, and nothing else", () => {
  const root = mkdtempSync(join(tmpdir(), "plan-test-"));
  const git = (...args) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@e2e.kg", "-c", "commit.gpgsign=false", ...args],
      { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
    ).trim();
  const commit = (name, text, message) => {
    writeFileSync(join(root, name), text);
    git("add", "-A");
    git("commit", "-q", "-m", message);
    return git("rev-parse", "HEAD");
  };
  try {
    git("init", "-q", "-b", "main");
    commit("a.txt", "one\n", "main: a");
    git("checkout", "-q", "-b", "work");
    const before = commit("b.txt", "mine\n", "work: b");
    git("checkout", "-q", "main");
    const base = commit("c.txt", "theirs\n", "main: c");
    const at = (head, more = {}) => onlyUpdated({ root, before, head, base, ...more });
    const not = (head, why, more) => assert.match(at(head, more).not ?? "", why);

    // «Update branch»: the base branch merged in, nothing else.
    git("checkout", "-q", "-b", "updated", before);
    git("merge", "-q", "--no-ff", "-m", "Merge main", "main");
    assert.deepEqual(at(git("rev-parse", "HEAD")), { from: before });

    // The same merge with a line of its own.
    git("checkout", "-q", "-b", "edited", before);
    git("merge", "-q", "--no-ff", "--no-commit", "main");
    not(
      commit("b.txt", "mine, and more\n", "Merge main, and an edit"),
      /not what git makes by itself/,
    );

    // A commit that is no merge.
    git("checkout", "-q", "-b", "pushed", before);
    not(commit("d.txt", "more\n", "work: d"), /not one merge/);

    // A merge of a branch that is not the base.
    git("checkout", "-q", "-b", "other", before);
    commit("e.txt", "else\n", "other: e");
    git("checkout", "-q", "-b", "mixed", before);
    git("merge", "-q", "--no-ff", "-m", "Merge other", "other");
    not(git("rev-parse", "HEAD"), /not a commit of the base branch/);

    // A conflict settled by hand.
    git("checkout", "-q", "main");
    const clash = commit("b.txt", "theirs\n", "main: b too");
    git("checkout", "-q", "-b", "settled", before);
    try {
      git("merge", "-q", "--no-ff", "--no-commit", "main");
    } catch {
      // The conflict: settled below.
    }
    not(commit("b.txt", "both\n", "Merge main, settled"), /a conflict was settled/, {
      base: clash,
    });

    // Not the head the last run saw; no head at all (the first push).
    git("checkout", "-q", "updated");
    not(git("rev-parse", "HEAD"), /not one merge on top of the head before it/, { before: base });
    not(git("rev-parse", "HEAD"), /no head before/, { before: "" });
    not(git("rev-parse", "HEAD"), /no head before/, { before: "0".repeat(40) });
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
