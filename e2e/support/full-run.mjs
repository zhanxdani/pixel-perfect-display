#!/usr/bin/env node
// The full run (docs/testing.md, «Контрольный прогон»): every spec in Chromium
// and the WebKit list, on main, for several merged pull requests at once —
// .github/workflows/full-run.yml. Here is what the workflows ask of it:
//
//   node support/full-run.mjs due --runs <runs.json> [--every 10] [--max-days 3]
//       Whether one is due now («Full run: due?», full-run-due.yml):
//       - nothing merged since the last green one, or one is on its way — no;
//       - `every` pull requests merged since — yes;
//       - a merge has waited `max-days` days — yes;
//       - the last one is red and something was merged since (the fix,
//         perhaps) — yes;
//       - there has been none yet — yes.
//
//   node support/full-run.mjs report --runs <runs.json> [--dry-run]
//       What a finished one leaves (the «Report» job): a red run opens the
//       issue «Контрольный прогон: красный» or adds to the open one, a green
//       run closes it; the specs that passed at the second try go to the issue
//       «Нестабильные тесты». --dry-run (a run on a branch) writes the same
//       to the summary of the run and touches no issue.
//
// runs.json — the runs of full-run.yml as the API lists them, the newest first:
//   gh api "repos/<owner>/<repo>/actions/workflows/full-run.yml/runs?branch=main&per_page=30"
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");

/** The name of a run of every browser (full-run.yml, run-name): a run of WebKit alone is not one. */
export const TITLE = "Full run";
export const RED_LABEL = "full-run";
export const FLAKY_LABEL = "flaky-tests";

/**
 * What the runs on main say: whether one is on its way, the last finished one
 * and the last green one. A cancelled run finished nothing.
 */
export function history(runs) {
  const real = runs.filter((r) => r.head_branch === "main" && r.display_title === TITLE);
  const done = real.filter(
    (r) => r.status === "completed" && ["success", "failure", "timed_out"].includes(r.conclusion),
  );
  return {
    running: real.some((r) => r.status !== "completed"),
    last: done[0] ? { sha: done[0].head_sha, green: done[0].conclusion === "success" } : null,
    green: done.find((r) => r.conclusion === "success")?.head_sha ?? null,
  };
}

/**
 * @param {object} s
 * @param {boolean} s.running      a full run is queued or in progress
 * @param {{ green: boolean } | null} s.last  the last finished one
 * @param {number} s.sinceGreen    pull requests merged since the last green one
 * @param {number} s.sinceLast     … since the last finished one
 * @param {number} s.oldestHours   how long the oldest of them has waited
 */
export function due({ running, last, sinceGreen, sinceLast, oldestHours, every, maxDays }) {
  const yes = (reason) => ({ due: true, reason });
  const no = (reason) => ({ due: false, reason });
  if (running) return no("a full run is queued or in progress");
  if (!last) return yes("no full run has finished on main yet");
  if (!last.green)
    return sinceLast > 0
      ? yes(`the last full run is red and ${sinceLast} merged since: the fix, perhaps`)
      : no("the last full run is red and nothing was merged since: it waits for the fix");
  if (sinceGreen === 0) return no("nothing merged since the last full run");
  if (sinceGreen >= every)
    return yes(`${sinceGreen} merged since the last full run (every ${every})`);
  if (oldestHours >= maxDays * 24)
    return yes(`a merge has waited ${Math.floor(oldestHours / 24)} days (${maxDays} at most)`);
  return no(
    `${sinceGreen} of ${every} merged since the last full run; the oldest has waited ${Math.floor(oldestHours)} h of ${maxDays * 24}`,
  );
}

/** The outputs of the parts of a job — { failed_1: "a.spec.ts b.spec.ts", flaky_2: "…", done_1: "yes" } — as lists. */
export function partsOf(result, outputs) {
  const list = (prefix) =>
    Object.entries(outputs ?? {})
      .filter(([k]) => k.startsWith(prefix))
      .flatMap(([, v]) => String(v).split(/\s+/))
      .filter(Boolean)
      .sort();
  const failed = list("failed_");
  return {
    ok: result === "success",
    failed,
    flaky: list("flaky_"),
    // Red with no failed spec to name: the stand did not start, the time ran out.
    broken: result !== "success" && failed.length === 0,
  };
}

/** The pull requests of the commits between two runs, from their messages: [{ number, title }]. */
export function mergedIn(commits) {
  const out = new Map();
  for (const c of commits) {
    const [subject, , ...rest] = c.commit.message.split("\n");
    const merge = /^Merge pull request #(\d+)/.exec(subject);
    const squash = /\(#(\d+)\)$/.exec(subject);
    if (merge) out.set(Number(merge[1]), rest.find((l) => l.trim())?.trim() ?? "");
    else if (squash && (c.parents ?? []).length < 2)
      out.set(Number(squash[1]), subject.replace(/\s*\(#\d+\)$/, ""));
  }
  return [...out].map(([number, title]) => ({ number, title })).sort((a, b) => a.number - b.number);
}

const code = (names) => names.map((n) => `\`${n}\``).join(", ");

/**
 * What a finished run tells: { red, body, flaky }. The texts are the owner's to
 * read. `branch` — a run that is not of main: no issue follows it.
 */
export function report({ sha, url, green, chromium, webkit, merged, branch }) {
  const red = !chromium.ok || !webkit.ok;
  const flaky = [
    chromium.flaky.length ? `Chromium — ${code(chromium.flaky)}` : "",
    webkit.flaky.length ? `WebKit — ${code(webkit.flaky)}` : "",
  ].filter(Boolean);
  if (!red)
    return {
      red,
      body: `Зелёный прогон на коммите \`${sha.slice(0, 7)}\`: ${url}`,
      flaky: flaky.length ? `${url}: ${flaky.join("; ")}` : null,
    };
  const where = branch ? `на ветке \`${branch}\`` : "на `main`";
  const lines = [`Полный прогон браузерных тестов ${where} не прошёл: ${url}`, ""];
  lines.push(`- проверенный коммит: \`${sha.slice(0, 7)}\``);
  if (chromium.failed.length) lines.push(`- упали в Chromium: ${code(chromium.failed)}`);
  if (webkit.failed.length) lines.push(`- упали в WebKit: ${code(webkit.failed)}`);
  const broken = [chromium.broken ? "Chromium" : "", webkit.broken ? "WebKit" : ""].filter(Boolean);
  if (broken.length)
    lines.push(
      `- не дошёл до конца (стенд не поднялся, вышло время или прогон отменён): ${broken.join(", ")} — причина в журнале прогона`,
    );
  if (flaky.length) lines.push(`- прошли только со второй попытки: ${flaky.join("; ")}`);
  lines.push("");
  if (merged.length)
    lines.push(
      `С прошлого зелёного прогона${green ? ` (\`${green.slice(0, 7)}\`)` : ""} слиты: ${merged
        .map((m) => `#${m.number}${m.title ? ` «${m.title}»` : ""}`)
        .join(", ")}.`,
      "",
    );
  if (!branch)
    lines.push(
      "Что делать (docs/testing.md, «Красный контрольный прогон»): найти среди этих слияний то, что сломало тест, и исправить отдельным запросом на слияние — либо отменить само слияние. Пока эта задача открыта, каждое новое слияние в `main` запускает прогон заново; зелёный прогон закроет её сам.",
    );
  return {
    red,
    body: lines.join("\n").trimEnd(),
    flaky: flaky.length ? `${url}: ${flaky.join("; ")}` : null,
  };
}

/* ---------------- the command line: git and the API ---------------- */

const git = (...args) => execFileSync("git", args, { cwd: ROOT, encoding: "utf8" }).trim();
const api = (...args) => execFileSync("gh", ["api", ...args], { encoding: "utf8" });
const output = (text) => {
  console.log(text);
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${text}\n`);
};

/**
 * First-parent commits of main after `sha`: each is one merged pull request —
 * a merge commit or a squash. A pull request merged by rebase brings each of
 * its commits as one of these, so its full run only comes sooner.
 */
function mergesSince(sha) {
  try {
    return git("rev-list", "--first-parent", "--reverse", "--format=%ct", `${sha}..HEAD`)
      .split("\n")
      .filter((l) => /^\d+$/.test(l))
      .map(Number);
  } catch {
    // A commit this clone does not know: everything is to be checked.
    return null;
  }
}

function dueNow(args) {
  const opt = (name, fallback) => (args.includes(name) ? args[args.indexOf(name) + 1] : fallback);
  const runs = JSON.parse(readFileSync(opt("--runs"), "utf8")).workflow_runs ?? [];
  const h = history(runs);
  const sinceGreen = h.green ? mergesSince(h.green) : null;
  const sinceLast = h.last ? mergesSince(h.last.sha) : null;
  const answer = due({
    running: h.running,
    // A green commit this clone does not know is no green run at all.
    last: h.last && (sinceGreen || !h.last.green) ? h.last : null,
    sinceGreen: sinceGreen?.length ?? 0,
    sinceLast: sinceLast?.length ?? 1,
    oldestHours: sinceGreen?.length ? (Date.now() / 1000 - sinceGreen[0]) / 3600 : 0,
    // An empty variable of the repository is the default, not zero.
    every: Number(opt("--every") || 10),
    maxDays: Number(opt("--max-days") || 3),
  });
  output(`due=${answer.due}`);
  output(`reason=${answer.reason}`);
}

function ensureLabel(repo, name, color, description) {
  try {
    api(
      `repos/${repo}/labels`,
      "-f",
      `name=${name}`,
      "-f",
      `color=${color}`,
      "-f",
      `description=${description}`,
    );
  } catch {
    // It is there already.
  }
}

function openIssue(repo, label) {
  const found = JSON.parse(api(`repos/${repo}/issues?state=open&labels=${label}&per_page=10`));
  return found.find((i) => !i.pull_request) ?? null;
}

function reportNow(args) {
  const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
  const env = process.env;
  const repo = env.GITHUB_REPOSITORY;
  const sha = env.GITHUB_SHA;
  const url = `${env.GITHUB_SERVER_URL}/${repo}/actions/runs/${env.GITHUB_RUN_ID}`;
  const runs = JSON.parse(readFileSync(opt("--runs"), "utf8")).workflow_runs ?? [];
  // A run on a branch is its starter's to read: no issue, and the merges of
  // main since the last green run are not its story.
  const dry = args.includes("--dry-run");
  // This run is still «in progress» in the list: the last green one is an earlier one.
  const green = dry ? null : history(runs).green;
  let merged = [];
  if (green && green !== sha) {
    try {
      merged = mergedIn(JSON.parse(api(`repos/${repo}/compare/${green}...${sha}`)).commits ?? []);
    } catch {
      // The list of what was merged is a help, not the report.
    }
  }
  const r = report({
    sha,
    url,
    green,
    chromium: partsOf(env.CHROMIUM, JSON.parse(env.CHROMIUM_OUT || "{}")),
    webkit: partsOf(env.WEBKIT, JSON.parse(env.WEBKIT_OUT || "{}")),
    merged,
    branch: dry ? env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME || "?" : null,
  });
  console.log(r.body);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${r.body}\n`);
  if (dry) {
    if (r.flaky) console.log(`Passed at the second try: ${r.flaky}`);
    if (r.red) process.exit(1);
    return;
  }

  ensureLabel(repo, RED_LABEL, "B60205", "Контрольный прогон красный (docs/testing.md)");
  const issue = openIssue(repo, RED_LABEL);
  if (r.red && issue) api(`repos/${repo}/issues/${issue.number}/comments`, "-f", `body=${r.body}`);
  else if (r.red)
    api(
      `repos/${repo}/issues`,
      "-f",
      "title=Контрольный прогон: красный",
      "-f",
      `body=${r.body}`,
      "-f",
      `labels[]=${RED_LABEL}`,
    );
  else if (issue) {
    api(`repos/${repo}/issues/${issue.number}/comments`, "-f", `body=${r.body}`);
    api("-X", "PATCH", `repos/${repo}/issues/${issue.number}`, "-f", "state=closed");
  }

  if (r.flaky) {
    ensureLabel(
      repo,
      FLAKY_LABEL,
      "FBCA04",
      "Тесты, прошедшие со второй попытки (docs/testing.md)",
    );
    const ledger =
      openIssue(repo, FLAKY_LABEL) ??
      JSON.parse(
        api(
          `repos/${repo}/issues`,
          "-f",
          "title=Нестабильные тесты",
          "-f",
          "body=Сюда контрольный прогон записывает тесты, которые прошли только со второй попытки (docs/testing.md, «Нестабильные тесты»). Тест, попавший сюда дважды, чинят в первую очередь; выключать его молча нельзя.",
          "-f",
          `labels[]=${FLAKY_LABEL}`,
        ),
      );
    api(`repos/${repo}/issues/${ledger.number}/comments`, "-f", `body=${r.flaky}`);
  }
  // Red whatever the jobs say (a part that ran out of time is «cancelled»):
  // «Full run: due?» reads the result of the run.
  if (r.red) process.exit(1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [command, ...args] = process.argv.slice(2);
  if (command === "due") dueNow(args);
  else if (command === "report") reportNow(args);
  else {
    console.error("usage: node support/full-run.mjs due|report --runs <runs.json> …");
    process.exit(2);
  }
}
