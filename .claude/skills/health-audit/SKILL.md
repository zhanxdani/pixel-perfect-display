---
name: health-audit
description: Repository Health Audit — reads the last 10–20 merged pull requests together, not one by one, and finds problems that repeat between them or appear only where they meet (logic, security, database, API, performance, dependencies, architecture, regressions, tests). Saves a report and machine-readable findings to the health-audit branch. Use when the user says «проверь здоровье репозитория», «health audit», «аудит репозитория», «проверь последние PR вместе», or asks what the recent changes broke together.
---

# Repository Health Audit

A single pull request was already checked when it was merged. This audit asks the question nobody asked then: **what do the last pull requests do together?** One changes a rule, another a function that enforced it, a third the page that relied on both. Each is right alone.

The audit reports. It changes no code, opens no issue and no pull request with fixes: the owner decides what to fix (docs/health-audit.md).

`$S` below is a new empty directory in your scratchpad. Run the commands from the repository root.

## 1. Scope

```bash
git fetch origin main
git fetch origin health-audit 2>/dev/null && git show origin/health-audit:registry.json > "$S/registry.json"
```

- The user named a number («последние 20») → `--count 20`.
- Otherwise, with a registry → `--since <head of the last audit in registry.audits> --count 15`: everything merged since, and never fewer than 15, so the new pull requests are read against the ones they landed on.
- No registry (the first audit) → `--count 15`.

```bash
node scripts/health-audit/collect.mjs --out "$S/scope" --count 15
```

It prints the pull requests, their layers, and the intersections: SQL objects, files and imports that several pull requests share, and the pairs worth reading together. Everything is in `$S/scope/scope.json`; each change is in `$S/scope/pr-<N>.diff`. Query `scope.json` with `node -e` or `jq`, do not read it whole. `direct_commits` are commits pushed to main without a pull request: read them too (`git show`), they were reviewed by nobody.

## 2. Automatic checks

Run them on `origin/main` at the scope's head, in a worktree if your checkout is elsewhere. They are part of the «regression» and «dependencies» answers and go to `checks` in the draft.

| Check          | Command                                                                                                                                                             | When it cannot run                                                                         |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `build`        | `bun install --frozen-lockfile && bun run build`                                                                                                                    | always runs                                                                                |
| `lint`         | `bun run lint`                                                                                                                                                      | always runs; errors fail it, the count of warnings goes to `note`                          |
| `dependencies` | `bun audit`                                                                                                                                                         | `not_run` with the reason. It sends package names and versions to the registry, never code |
| `sql_tests`    | every `supabase/tests/*_test.sql` on a database built the way `e2e/run.sh` builds one, **before** any e2e run (the specs leave rows behind that fail the SQL tests) | no PostgreSQL → `not_run`                                                                  |
| `e2e`          | `e2e/run.sh` with the specs of the features the intersections touch, not the whole suite (e2e/README.md); on WebKit too for what runs in Telegram or on iPhones     | no PostgreSQL or PostgREST → `not_run`                                                     |

A check that did not run is `not_run` with a note, never `passed`. A failing check is a finding (`regression`, or `dependencies`): find which pull request broke it with `git bisect` or by the files it touches.

## 3. Each pull request, briefly

Read every diff once, to know what each pull request **meant** to do and what it **promises** to the rest of the code: the rules it adds, the functions and columns it creates or redefines, the shapes it returns, the tests it brings. Keep one or two lines per pull request. Note mistakes you see on the way, but do not stop here: this pass is the preparation.

The diffs are large (a feature is 100–500 KB). Cluster the pull requests by area from `scope.json` and, when the scope does not fit one context, give each cluster to a subagent with the checklists and ask for the promises and the suspicions back, with file and line. Read the heaviest pairs yourself.

## 4. Where they meet

This is the audit. Go through `intersections` in this order, and through [checklists.md](checklists.md) for every layer the pull requests touch.

1. **`sql_objects`.** A function defined by two pull requests: the later `create or replace` replaced the whole body. Diff the two bodies (`git show <merge>:<migration>`), and check that every guard of the earlier one is still there — `assert_*`, `auth.uid()`, the blocked-account check, `security definer` with `set search_path`, the `revoke`/`grant` after it. A table altered after it was created: do the functions, policies, `types.ts` and the code of the earlier pull request know the new column, constraint or default?
2. **`files`.** A file several pull requests changed: read it in main as it is now, top to bottom, as one text. Look for the half of an earlier change that a later one overwrote, two mechanisms for one thing, a condition that no longer covers the cases added later.
3. **`import_links`.** One pull request changed a module, another wrote code against it. Does the caller pass what the function takes now, and handle what it returns now?
4. **Contracts with no shared file.** These are the ones the collector cannot see; find them from the promises of step 3:
   - a rule one pull request introduced (who may see or do something; a switch that hides a section) and every place added by the others that should obey it — search main for the other readers and writers of the same table, flag, role, route;
   - an SQL function's result and every `supabase.rpc("…")` caller; a table and every `.from("…")`; an edge function and every `functions.invoke`;
   - a route, sitemap entry, i18n key, Telegram or email template that one pull request renamed or removed and another still uses;
   - the same thing in three languages and in both shells (site, Telegram Mini App, Android).
5. **Recurring.** The same kind of mistake in two or more pull requests is one finding with `pattern: "recurring"`, all of them in `prs`, and a recommendation that stops the next one: a lint rule, a test, a line in AGENTS.md — not a list of places to patch.

Write down every intersection you examined in `intersections`, the clean ones with `"result": "clean"`. What you could not examine is `"not_checked"` with the reason. This list is the proof of what the audit covered.

## 5. Verify

A finding goes to the report only after it is verified against **main at the scope's head**, not against the diff: a later pull request may have fixed it.

- Open the file in main and quote the line. If it is gone, there is no finding.
- Reproduce where it is cheap: a `psql` query on the test database, a unit of code run with `node`/`bun`, a request against the local stack, a Playwright step. Then `confidence: "confirmed"`.
- Read to the end, not run → `"likely"`, and `evidence` says what was read and what was not run.
- Try to refute it: is there a guard one level up (RLS under the RPC, a check in the caller, a trigger)? Is there a test that would be failing if it were true?
- A guess is not a finding. Drop it, or name it in `overview` as a thing to look at.

Never run anything against production (`.env` points there): the local e2e database only.

## 6. The old findings

Every finding in `$S/registry.json` with `"status": "open"` is checked again in main:

- still there → `still_open` (`{ "id": "HA-0007" }`; add `severity`, `files` or other fields only to correct them);
- gone → `resolved` with `"status": "fixed"` and the pull request or commit that fixed it in `resolution`;
- the user said to live with it, or that it is not a problem → `resolved` with `"accepted"` or `"false_positive"` and their words in `resolution`. Only the user closes a finding this way.

`save.mjs` refuses a draft that leaves an open finding unmentioned. Do not report as new what the registry already holds, whatever its status.

## 7. The draft

Write `$S/draft.json`. Texts are in Russian, in the words the owner uses for the feature, without jargon where a plain word exists. Field values and limits: `scripts/health-audit/schema.json`.

```json
{
  "overview": "Состояние репозитория в 3–6 предложениях: что главное, что повторяется, чему можно доверять.",
  "checks": {
    "build": { "status": "passed" },
    "lint": { "status": "passed", "note": "0 ошибок, 41 предупреждение" },
    "sql_tests": { "status": "not_run", "note": "в контейнере нет PostgreSQL" },
    "e2e": { "status": "not_run", "note": "то же" },
    "dependencies": { "status": "failed", "note": "13 высоких, 9 средних" }
  },
  "intersections": [
    {
      "prs": [160, 162, 163],
      "subject": "функция shop_item_card переопределена три раза",
      "result": "problem",
      "findings": ["shop-card-hidden"]
    },
    {
      "prs": [165, 167],
      "subject": "get_site_flags: ключи выключателей",
      "result": "clean",
      "note": "все четыре ключа на месте, права те же"
    }
  ],
  "findings": [
    {
      "key": "shop-card-hidden",
      "title": "Одна строка: что сломано и для кого",
      "category": "security",
      "severity": "high",
      "confidence": "confirmed",
      "pattern": "cross_pr",
      "prs": [160, 163],
      "files": [
        { "path": "supabase/migrations/….sql", "line": 212, "note": "проверка потеряна здесь" }
      ],
      "problem": "Что не так: что обещал один PR и что сделал другой.",
      "evidence": "Как проверено: что запущено или прочитано и что получено.",
      "impact": "Кто и что из-за этого теряет.",
      "recommendation": "Что сделать; для повторяющихся — что остановит следующий случай."
    }
  ],
  "still_open": [{ "id": "HA-0003" }],
  "resolved": [
    {
      "id": "HA-0001",
      "status": "fixed",
      "resolution": "Исправлено в PR #174: проверка возвращена в функцию."
    }
  ]
}
```

`category`: `logic`, `security`, `database`, `api`, `performance`, `dependencies`, `architecture`, `regression`, `testing` — one, the closest to the cause. `severity` by the harm, not by the effort (schema.json describes the four levels). An audit with no findings is a valid audit: `"findings": []` and an overview that says what was checked.

## 8. Save

```bash
node scripts/health-audit/save.mjs --draft "$S/draft.json" --scope "$S/scope/scope.json" --store "$S/store" --check
```

`--check` validates against the registry and prints the report. For it and for the real run, `$S/store` is a checkout of the branch:

```bash
git worktree add "$S/store" origin/health-audit            # the branch exists
git worktree add --orphan -b health-audit "$S/store"       # the first audit
```

Then, without `--check`:

```bash
node scripts/health-audit/save.mjs --draft "$S/draft.json" --scope "$S/scope/scope.json" --store "$S/store"
git -C "$S/store" add -A && git -C "$S/store" commit -m "Health audit <id>: <open> open, <new> new, <resolved> resolved"
git -C "$S/store" push origin HEAD:health-audit
git worktree remove "$S/store"
```

The `health-audit` branch holds only what `save.mjs` writes. It is never merged into `main` and deploys nothing; the user's request for an audit is the permission to push it. No force-push: if the push is rejected, another audit was saved meanwhile — fetch, check out the new head and run `save.mjs` again. Do not edit the branch's files by hand, and do not commit the audit's results to `main` or to a working branch.

## 9. Tell the user

In Russian, short: how many pull requests, the checks in one line, then the findings from the most serious down — the title, why it matters, the pull requests — the cross-PR and recurring ones first. Then what was closed since the last audit, and the link to `audits/<id>/report.md` on the `health-audit` branch. Say plainly what was not checked. Do not start fixing: ask which findings to take.

## Rules

- The code is proprietary (AGENTS.md): no outside scanner, linter service or paste site gets the code or the diffs. `bun audit` is the only network check.
- A report quotes the line it needs, not the file.
- Secrets found in the code are a `critical` finding that names the file and line and never the value.
