// node --test e2e/support/shards.test.mjs — the parts of «Checks» (shards.mjs).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { plan, specFiles, timesFromLog } from "./shards.mjs";

const times = JSON.parse(readFileSync(new URL("../shard-times.json", import.meta.url), "utf8"));

test("every spec file goes to exactly one of the eight parts", () => {
  const files = specFiles();
  assert.ok(files.length > 50, `found ${files.length} spec files`);
  const parts = plan(files, times, 8);
  const all = parts.flatMap((p) => p.files);
  assert.equal(all.length, files.length);
  assert.deepEqual([...all].sort(), files);
  for (const p of parts) assert.ok(p.files.length > 0);
});

test("the parts take about the same time", () => {
  const parts = plan(specFiles(), times, 8);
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

test("times are read from the list reporter, every unit, retries and slow notes ignored", () => {
  const log = [
    "2026-12-04T23:26:36Z   ✓   13 [chromium] › mvp.spec.ts:7:1 › catalog → booking (25.5s)",
    "  ✓  14 [chromium] › mvp.spec.ts:40:1 › second (500ms)",
    "  ✘  15 [chromium] › a.spec.ts:3:3 › A › slow (1.5m)",
    "Slow test file: [chromium] › mvp.spec.ts (26.0s)",
    "  116 passed (13.8m)",
  ].join("\n");
  assert.deepEqual(timesFromLog(log), { "mvp.spec.ts": 26, "a.spec.ts": 90 });
});
