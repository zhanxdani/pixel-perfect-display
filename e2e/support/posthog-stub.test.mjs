// What the page keeps until PostHog's script arrives (src/lib/posthogStub.ts,
// docs/carousels.md, «Аналитика») is in the form that script takes over:
//   node --test e2e/support/posthog-stub.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { posthogStub } from "../../src/lib/posthogStub.ts";

// init_from_snippet() of array.js: each [token, config] of _i starts the
// library, then the calls of the stub itself, an array, are made in order.
function takeOver(stub) {
  const made = [];
  for (const [token, config, name] of stub._i) made.push(["init", token, config, name]);
  for (const [method, ...args] of stub) made.push([method, ...args]);
  return made;
}

test("the library starts with the key and the settings, then gets the events sent before it", () => {
  const stub = posthogStub("phc_key", { api_host: "https://eu.i.posthog.com" });
  stub.capture("quiz_start", { lang: "ru" });
  stub.register({ a: 1 });
  assert.deepEqual(takeOver(stub), [
    ["init", "phc_key", { api_host: "https://eu.i.posthog.com" }, undefined],
    ["capture", "quiz_start", { lang: "ru" }],
    ["register", { a: 1 }],
  ]);
  assert.ok(Array.isArray(stub._i) && Array.isArray(stub.people));
});
