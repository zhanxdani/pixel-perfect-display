#!/usr/bin/env node
// What a run of «Checks» does with the e2e specs (docs/testing.md, «Что
// запускается до слияния»):
//
//   every spec  a run by hand; a pull request from a batch/ branch; one that
//               carries the label full-e2e; a change impact.mjs cannot place;
//   some        the specs the change calls for (impact.mjs);
//   none        a change no spec can see (documentation).
//
// A draft runs none of them whatever the answer: its specs run when it is
// marked ready for review. The specs of a run are cut into parts of about the
// same time (shards.mjs).
//
//   node support/plan.mjs --event pull_request --draft false --head-ref <branch>
//                         --labels a,b --base HEAD^1 [--budget 540] [--max 6]
//
// Prints what it decided and why. Under GitHub Actions it also writes the
// outputs of the step — mode, run, matrix — and the summary of the job.
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { changesBetween, rulesOf, select, survey } from "./impact.mjs";
import { matrix, specFiles } from "./shards.mjs";

const E2E = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The label of a pull request that runs every spec before it is merged. */
export const FULL_LABEL = "full-e2e";
/** A branch that collects the pull requests of one plan: its own pull request runs every spec. */
export const BATCH = /^batch\//;

/**
 * @param {{ event: string, draft?: boolean, headRef?: string, labels?: string[] }} facts
 * @param {() => { mode: "none" | "some" | "all", specs: string[], why: object[] }} impact
 *   asked only when the facts alone do not say «every spec»
 */
export function plan(facts, impact) {
  const pull = facts.event === "pull_request";
  let reason = null;
  if (!pull) reason = "a run by hand";
  else if (BATCH.test(facts.headRef ?? "")) reason = `the pull request of ${facts.headRef}`;
  else if ((facts.labels ?? []).includes(FULL_LABEL)) reason = `the label ${FULL_LABEL}`;
  const selection = reason ? { mode: "all", specs: [], why: [] } : impact();
  const draft = pull && !!facts.draft;
  return {
    mode: selection.mode,
    reason: reason ?? "the change itself",
    draft,
    run: !draft && selection.mode !== "none",
    // null: the whole suite, whatever it is when the parts are cut.
    specs: selection.mode === "all" ? null : selection.specs,
    why: selection.why,
  };
}

/** The summary of the job, in Markdown. */
export function summary(p, total, parts) {
  const count = p.specs === null ? total : p.specs.length;
  const lines = [];
  if (p.draft) {
    lines.push("### E2E: not run — the pull request is a draft");
    lines.push("");
    lines.push(
      p.mode === "none"
        ? "Marked ready for review, it runs no spec either: no spec can see this change."
        : `Marked ready for review, it runs ${count} of ${total} specs.`,
    );
  } else if (p.mode === "none") {
    lines.push("### E2E: not run — no spec can see this change");
  } else {
    lines.push(
      `### E2E: ${count} of ${total} specs, ${parts} ${parts === 1 ? "part" : "parts"} — ${p.reason}`,
    );
  }
  const told = p.why.filter((w) => w.verdict !== "none");
  if (told.length) {
    lines.push("", "| Changed | Runs | Why |", "| --- | --- | --- |");
    for (const w of told)
      lines.push(
        `| \`${w.file}\` | ${w.verdict === "all" ? "every spec" : w.specs.length} | ${w.notes.join("; ").replaceAll("|", "\\|")} |`,
      );
  }
  if (p.specs?.length) lines.push("", p.specs.map((s) => `\`${s}\``).join(" "));
  if (!p.draft && p.mode === "some")
    lines.push(
      "",
      `Every spec runs on main, for several merged pull requests at once (docs/testing.md); before the merge — with the label \`${FULL_LABEL}\` or «Checks» run by hand on the branch.`,
    );
  return `${lines.join("\n")}\n`;
}

function main(args) {
  const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const facts = {
    event: opt("--event", "workflow_dispatch"),
    draft: opt("--draft", "false") === "true",
    headRef: opt("--head-ref", ""),
    labels: opt("--labels", "")
      .split(",")
      .map((l) => l.trim())
      .filter(Boolean),
  };
  const base = opt("--base", "HEAD^1");
  const p = plan(facts, () =>
    select(changesBetween(join(E2E, ".."), base, opt("--head", "HEAD")), survey(), rulesOf()),
  );
  const all = specFiles();
  const times = JSON.parse(readFileSync(join(E2E, "shard-times.json"), "utf8"));
  const parts = p.run
    ? matrix(p.specs ?? all, times, Number(opt("--budget", 540)), Number(opt("--max", 6)))
    : [];
  const text = summary(p, all.length, parts.length);
  console.log(text);
  for (const part of parts)
    console.log(`part ${part.part}/${part.of}, about ${part.seconds} s: ${part.files}`);
  if (process.env.GITHUB_OUTPUT)
    appendFileSync(
      process.env.GITHUB_OUTPUT,
      // A job that does not run still reads its matrix: never an empty one.
      `mode=${p.mode}\nrun=${p.run}\nmatrix=${JSON.stringify(parts.length ? parts : [{ part: 0, of: 0, files: "" }])}\n`,
    );
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main(process.argv.slice(2));
