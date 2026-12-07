#!/usr/bin/env node
// What a run of «Checks» does with the e2e specs (docs/testing.md, «Какие
// спеки запускаются»):
//
//   every spec  a run by hand; a pull request from a batch/ branch; one that
//               carries the label full-e2e; a change impact.mjs cannot place;
//   some        the specs the change calls for (impact.mjs);
//   none        a change no spec can see (documentation).
//
// A draft runs none of them whatever the answer: its specs run when it is
// marked ready for review. A push that only brought the base branch into the
// pull request («Update branch») does not run them again: they passed on the
// head before it («Обновление ветки»). The specs of a run are cut into parts of
// about the same time (shards.mjs).
//
// And whether the run needs the «SQL tests» job: only when the change touches
// what that job reads (impact.json, «database») or a path nothing places.
//
//   node support/plan.mjs --event pull_request --draft false --head-ref <branch>
//                         --labels a,b --base HEAD^1 [--budget 540] [--max 6]
//                         [--action synchronize --before <sha> --head-sha <sha>
//                          --repo <owner/name> --after-update carry|run]
//
// Prints what it decided and why. Under GitHub Actions it also writes the
// outputs of the step — mode, run, sql, matrix — and the summary of the job.
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { changesBetween, matcher, rulesOf, select, survey } from "./impact.mjs";
import { matrix, specFiles } from "./shards.mjs";

const E2E = join(dirname(fileURLToPath(import.meta.url)), "..");

/** The label of a pull request that runs every spec before it is merged. */
export const FULL_LABEL = "full-e2e";
/** A branch that collects the pull requests of one plan: its own pull request runs every spec. */
export const BATCH = /^batch\//;

/**
 * @param {object} facts
 * @param {string} facts.event
 * @param {boolean} [facts.draft]
 * @param {string} [facts.headRef]
 * @param {string[]} [facts.labels]
 * @param {(file: string) => boolean} [facts.database]  what the «SQL tests» job reads
 * @param {() => string | null} [facts.updated]  the head the specs passed on, when
 *   this push only brought the base branch in — asked only when specs would run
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
  const wanted = !draft && selection.mode !== "none";
  // «Every spec» by the facts means every spec, after an update of the branch too.
  const carried = (wanted && !reason && facts.updated?.()) || null;
  const reads = facts.database ?? (() => true);
  return {
    mode: selection.mode,
    reason: reason ?? "the change itself",
    draft,
    carried,
    run: wanted && !carried,
    // Every check of a run that reads no change; else what the job reads, and
    // a path nothing places.
    sql: !!reason || selection.why.some((w) => w.unknown || reads(w.file)),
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
  } else if (p.carried) {
    lines.push("### E2E: not run again — this push only brought the base branch in");
    lines.push("");
    lines.push(
      `The ${count} of ${total} specs of this pull request passed on \`${p.carried.slice(0, 7)}\`, its head before the update, and the update is what git merges by itself. What the merged changes do together is the full run's to see (docs/testing.md, «Обновление ветки»).`,
    );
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
  if (!p.sql) lines.push("", "«SQL tests»: not run — the change touches nothing that job reads.");
  if (!p.draft && !p.carried && p.mode === "some")
    lines.push(
      "",
      `Every spec runs on main, for several merged pull requests at once (docs/testing.md); before the merge — with the label \`${FULL_LABEL}\` or «Checks» run by hand on the branch.`,
    );
  return `${lines.join("\n")}\n`;
}

/**
 * Whether the push only brought the base branch into the pull request: the new
 * head is a merge of the head before it with a commit of the base branch, and
 * its tree is exactly what git merges by itself — no conflict settled by hand,
 * nothing added on the way. → { from: the head before } or { not: why }. Any
 * doubt is «not»: the specs run.
 *
 * @param {{ root: string, before: string, head: string, base: string }} at
 *   `before` and `head` — the heads of the pull request before and after the
 *   push; `base` — the commit of the base branch the run checks against
 */
export function onlyUpdated({ root, before, head, base }) {
  const git = (...args) =>
    execFileSync("git", args, {
      cwd: root,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  const ok = (...args) => {
    try {
      return git(...args);
    } catch {
      return null;
    }
  };
  if (!/^[0-9a-f]{40}$/.test(before) || /^0+$/.test(before) || !head)
    return { not: "no head before this push" };
  try {
    // A checkout of two commits knows no parents: the history, without the files.
    if (git("rev-parse", "--is-shallow-repository") === "true")
      git(
        "fetch",
        "--quiet",
        "--no-tags",
        "--filter=blob:none",
        "--unshallow",
        "origin",
        head,
        base,
      );
    const [, first, second, ...more] = git("rev-list", "--parents", "-n", "1", head).split(" ");
    if (first !== before || !second || more.length)
      return { not: "the push is not one merge on top of the head before it" };
    if (ok("merge-base", "--is-ancestor", second, base) === null)
      return { not: "what it merged in is not a commit of the base branch" };
    // Fails on a conflict; a tree of its own means the commit carries more than the merge.
    const merged = ok("merge-tree", "--write-tree", "--no-messages", first, second);
    if (merged === null || merged !== git("rev-parse", `${head}^{tree}`))
      return {
        not: "the merge is not what git makes by itself: a conflict was settled, or more came with it",
      };
    return { from: before };
  } catch (e) {
    return { not: `the history could not be read (${String(e.message).split("\n")[0]})` };
  }
}

/** Whether the «E2E» check of a commit is green (the API; the token needs `checks: read`). */
function greenE2E(repo, sha) {
  try {
    const runs = JSON.parse(
      execFileSync(
        "gh",
        ["api", `repos/${repo}/commits/${sha}/check-runs?check_name=E2E&filter=latest`],
        { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] },
      ),
    ).check_runs;
    return runs.length > 0 && runs.every((r) => r.conclusion === "success");
  } catch {
    return false;
  }
}

function main(args) {
  const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const root = join(E2E, "..");
  const rules = rulesOf();
  const base = opt("--base", "HEAD^1");
  const facts = {
    event: opt("--event", "workflow_dispatch"),
    draft: opt("--draft", "false") === "true",
    headRef: opt("--head-ref", ""),
    labels: opt("--labels", "")
      .split(",")
      .map((l) => l.trim())
      .filter(Boolean),
    database: matcher(rules.database),
    // The variable of the repository E2E_AFTER_UPDATE=run: the specs again
    // after every update of the branch.
    updated: () => {
      if (opt("--action") !== "synchronize" || opt("--after-update") === "run") return null;
      const update = onlyUpdated({
        root,
        before: opt("--before", ""),
        head: opt("--head-sha", ""),
        base: execFileSync("git", ["rev-parse", base], { cwd: root, encoding: "utf8" }).trim(),
      });
      if (update.from && !greenE2E(opt("--repo", ""), update.from))
        update.not = `«E2E» of ${update.from.slice(0, 7)}, the head before it, is not green`;
      // For whoever wonders why «Update branch» ran the specs again.
      if (update.not) console.log(`Not an update of the branch alone: ${update.not}.\n`);
      return update.not ? null : update.from;
    },
  };
  const p = plan(facts, () =>
    select(changesBetween(root, base, opt("--head", "HEAD")), survey(), rules),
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
      `mode=${p.mode}\nrun=${p.run}\nsql=${p.sql}\nmatrix=${JSON.stringify(parts.length ? parts : [{ part: 0, of: 0, files: "" }])}\n`,
    );
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, text);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1])
  main(process.argv.slice(2));
