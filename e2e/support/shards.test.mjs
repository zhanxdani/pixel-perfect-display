// node --test e2e/support/shards.test.mjs — the parts of an e2e run (shards.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { matrix, partsFor, plan, specFiles, timesFromLog } from "./shards.mjs";

const times = JSON.parse(readFileSync(new URL("../shard-times.json", import.meta.url), "utf8"));

test("every spec file goes to exactly one part", () => {
  const files = specFiles();
  assert.ok(files.length > 50, `found ${files.length} spec files`);
  for (const of of [1, 3, 8]) {
    const parts = plan(files, times, of);
    const all = parts.flatMap((p) => p.files);
    assert.equal(all.length, files.length);
    assert.deepEqual([...all].sort(), files);
    for (const p of parts) assert.ok(p.files.length > 0);
  }
});

test("the parts take about the same time", () => {
  const parts = plan(specFiles(), times, 4);
  const t = parts.map((p) => p.time);
  assert.ok(Math.max(...t) - Math.min(...t) <= 120, `parts: ${t.join(", ")} s`);
});

test("a file without a time weighs the median; the same input gives the same parts", () => {
  const files = ["a.spec.ts", "b.spec.ts", "c.spec.ts", "new.spec.ts"];
  const t = { "a.spec.ts": 100, "b.spec.ts": 10, "c.spec.ts": 30 };
  const parts = plan(files, t, 2);
  assert.deepEqual(parts, [
    { files: ["a.spec.ts"], time: 100 },
    { files: ["b.spec.ts", "c.spec.ts", "new.spec.ts"], time: 70 },
  ]);
  assert.deepEqual(plan(files, t, 2), parts);
});

test("as many parts as keep each within the budget, and no more than the specs", () => {
  const t = { "a.spec.ts": 100, "b.spec.ts": 100, "c.spec.ts": 100 };
  const files = Object.keys(t);
  assert.equal(partsFor(files, t, 540, 6), 1);
  assert.equal(partsFor(files, t, 150, 6), 2);
  assert.equal(partsFor(files, t, 100, 6), 3);
  assert.equal(partsFor(files, t, 10, 6), 3);
  assert.equal(partsFor(files, t, 10, 2), 2);
  assert.equal(partsFor(["a.spec.ts"], t, 10, 6), 1);
});

test("the matrix of a workflow names the files of each part", () => {
  const t = { "a.spec.ts": 100, "b.spec.ts": 60, "c.spec.ts": 50 };
  assert.deepEqual(matrix(Object.keys(t), t, 120, 6), [
    { part: 1, of: 2, files: "a.spec.ts", seconds: 100 },
    { part: 2, of: 2, files: "b.spec.ts c.spec.ts", seconds: 110 },
  ]);
  assert.deepEqual(matrix([], t, 120, 6), []);
});

test("the whole suite fits the parts «Full run» may take", () => {
  const m = matrix(specFiles(), times, 540, 6);
  assert.ok(m.length >= 1 && m.length <= 6);
  assert.equal(m.flatMap((p) => p.files.split(" ")).length, specFiles().length);
});

test("times are read from run.sh's own line for a file", () => {
  const log = [
    "→ shop.spec.ts (3/101)",
    "  ✓   1 [chromium] › shop.spec.ts:7:1 › first (25.5s)",
    "2026-12-07T05:00:00Z = shop.spec.ts: passed in 34.5 s",
    "= a.spec.ts: passed (flaky) in 12.0 s",
    "= b.spec.ts: failed in 90.1 s",
  ].join("\n");
  assert.deepEqual(timesFromLog(log), { "shop.spec.ts": 34.5, "a.spec.ts": 12, "b.spec.ts": 90.1 });
});

test("without those lines: from the list reporter, every unit, slow notes ignored", () => {
  const log = [
    "2026-12-04T23:26:36Z   ✓   13 [chromium] › mvp.spec.ts:7:1 › catalog → booking (25.5s)",
    "  ✓  14 [chromium] › mvp.spec.ts:40:1 › second (500ms)",
    "  ✘  15 [chromium] › a.spec.ts:3:3 › A › slow (1.5m)",
    "Slow test file: [chromium] › mvp.spec.ts (26.0s)",
    "  116 passed (13.8m)",
  ].join("\n");
  assert.deepEqual(timesFromLog(log), { "mvp.spec.ts": 26, "a.spec.ts": 90 });
});
