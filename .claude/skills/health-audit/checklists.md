# Checklists of the Repository Health Audit

What to look for in each of the nine categories, in this project. Each has the cross-PR questions first: they are the reason for the audit. The single-PR ones are the usual review, kept short.

The project: TanStack Start on Cloudflare Workers (`src/server.ts`, `src/routes`), Supabase for the database, auth, files and edge functions. The rules live in the database: RLS policies and `security definer` functions (`supabase/migrations`), tested by `supabase/tests`. The site is in Russian, English and Kyrgyz (`src/i18n`, routes `en.*` and `ky.*`) and runs as a site, a Telegram Mini App and an Android shell.

## logic — business rules

Between pull requests:

- A rule lives in two places (an SQL function and the page, the page and the email, the site and the Telegram bot) and only one was changed later.
- A later feature adds a new state, role or kind (a new status, «staff», a seller, a world tour) and an earlier `if`/`case`/`check` has no branch for it: what does the default do?
- A switch or flag (`site_flags`, a setting in the profile) added by one pull request and a feature added by another that should obey it: links, pages, sitemap, search, the ram's answers, notifications.
- Two pull requests compute the same number differently: price and currency, counts, ratings, dates and time zones, the season.
- Money: rounding, the currency shown against the currency charged, a price changed between the card and the booking.

In one: off-by-one in dates and limits, an empty list or `null` not handled, a state machine that can be left by a path the interface does not offer but the API does.

## security — holes and leaks

Between pull requests:

- A `security definer` function redefined later without the guard the earlier version had: `assert_admin()`/`assert_moderator()`, `auth.uid()` ownership, the blocked-account check (docs/dual-mode.md: a blocked account can do nothing), `set search_path`.
- A new table or column that an **older** function or view returns whole (`select *`, `to_jsonb(row)`, `row_to_json`): the new private column now leaks through the old public function.
- A new role or right (moderator, staff, seller) and the older policies and functions written when only admin and owner existed: does the new role get too much, or does a check `is_admin` silently exclude them where the interface shows the button?
- Contacts and personal data (phone, WhatsApp, email, Telegram id): one pull request hides them behind a rule, another adds a card, export, notification or JSON-LD that shows them.
- A page hidden by one pull request and still listed by another's sitemap, search, share link or prerender.

In one:

- After `create table`: `revoke all … from anon, authenticated`, then explicit grants, and the table listed in `supabase/tests/cc_grants_test.sql` (AGENTS.md). After `create function`: `revoke … from public`, grant to who calls it.
- RLS enabled, and a policy for each of select/insert/update/delete that exists as a grant.
- Tokens: nothing secret in the URL, in `localStorage` beyond what is already there, in logs, in an error text, in analytics events; redirects only to our own hosts.
- Edge functions and `src/routes/api.*`: who may call them (`cron-auth`, the JWT, a signature), input validated, no service-role key reachable from the client bundle (`*.server.ts`).
- User text rendered as HTML, built into SQL (`format('%s')` instead of `%I`/`%L`), or into a URL.
- Secrets committed. Name the file, never the value.

## database — SQL, migrations, relations

Between pull requests:

- Migration order: the timestamps in the names against the order the pull requests were merged. A migration that sorts **before** one already applied in production may never run there, or run on a schema it does not expect.
- An applied migration edited (status `modified` in `scope.json`): a finding by itself.
- An object created by one migration and assumed by another that can run without it; `drop` of something a later-timestamped migration still uses.
- `src/integrations/supabase/types.ts` against the migrations of all the pull requests together: it is generated, so a column or function missing from it means it was generated before the last migration, and the code is typed against the old shape.
- A column added `not null` without a default, or a new `check`/`unique`, against rows that older code or the seed still writes.
- A foreign key without `on delete`: what happens to the new table when a user deletes the account (`delete-account`), a tour is soft-deleted, a seller is removed?

In one: an `update`/`delete` without `where` (production loads `safeupdate`; see #166), a migration that is not safe to run twice, an index missing for a new filter or foreign key, a trigger that fires on its own update, a function `volatile` where it should be `stable`.

## api — requests and answers

Between pull requests:

- An SQL function's arguments or result changed by one pull request, called with `supabase.rpc` by code from another. Compare the final `returns`/`jsonb_build_object` in main with every caller's type and every field it reads.
- `src/routes/api.*`, sitemaps, the Telegram callback, edge functions: the shape they return against every `fetch` and `functions.invoke`, and against the cache (`src/lib/serverCache.ts`, `Cache-Control`): an old cached shape served to new code.
- A renamed or removed route, query parameter, i18n key, storage path, event name still used elsewhere — in code, in an email or Telegram template, in a stored short link.
- Outside APIs (Telegram, WhatsApp, Resend, the rates and weather sources, the eSIM provider): two pull requests calling one with different assumptions; a failure of the source handled in one place and not in the other.
- Deployed pieces that update separately: the worker deploys on merge, migrations and edge functions when someone applies them. Does the new site work against the database one migration behind, and the reverse?

In one: errors swallowed, a 200 with an error inside, no timeout, an answer not validated before use.

## performance — slow queries, wasted work

Between pull requests:

- A page whose loader got one more query from each of several pull requests: count the round trips of the tour page, the home page and the catalog now.
- A public function (`get_*_home`, cards, lists) that later pull requests made heavier: a new join or subquery per row.
- Several features each adding a listener, timer, script or a large import to the first screen (`__root.tsx`, the home page): the bundle and the main thread now.
- The same data fetched by two components added in different pull requests instead of one shared query.

In one: N+1 in a loop, `select *` where three columns are used, a filter or sort without an index, an unbounded list, a cache key that misses a parameter (language, currency), an image without sizes, work done on every render or every request that could be done once.

## dependencies

- `bun audit`: high and critical advisories, and whether the vulnerable package is in what ships (the worker, the client bundle) or only in the build tools. Say which.
- `package.json` and `bun.lock` across the pull requests: a package added by one and never imported in main; two libraries for one job; a version bumped by one pull request under code written by another; `overrides` that hide a problem; the lockfile out of step with `package.json` (`bun install --frozen-lockfile` fails).
- `e2e/package.json` pins Playwright separately: the same check.
- A licence that does not fit a proprietary product.

## architecture — the project's own structure

The rules are the project's, not general taste: AGENTS.md, `src/routes/README.md`, `docs/*.md`.

Between pull requests:

- The same helper, type, constant or SQL fragment written again in several pull requests: copies that will drift. One finding, `recurring`.
- Two mechanisms for one thing (two ways to read the language, the currency, the current user, a flag) after different pull requests each added their own.
- A feature's code spreading outside its folder, or a shared module (`src/lib/utils.ts`, `__root.tsx`, `i18n/index.ts`) growing a branch per feature.
- A doc (`docs/<feature>.md`) that an earlier pull request wrote and a later one made false.

In one: a route outside the file conventions; a server-only module imported by the client; `types.ts` or `routeTree.gen.ts` edited by hand; a text hard-coded in one language; a `en.*`/`ky.*` route missing for a new page; a migration not named `<timestamp>_cc_<what>.sql`.

## regression — what used to work

Between pull requests:

- The build, lint, SQL tests and e2e specs on main now: each pull request passed them on its own base, not on the sum.
- A shared component, style token, hook or helper changed for one feature and used by older ones: open the other users.
- A spec or SQL test edited by a later pull request so that it passes: was the expectation weakened (an assertion removed, `skip`, a looser selector), and was that the intent?
- Behaviour that only one shell exercises: the Telegram Mini App, the Android shell, WebKit; Russian works, Kyrgyz does not.
- A pull request that removes something (#171, «без хвостов») against every later or parallel user of what was removed.

## testing — missing and weak tests

Between pull requests:

- Each feature has its own spec and nothing covers the combination: the rule of one against the page of another. Name the missing test concretely.
- A function redefined by a later migration whose SQL test still exercises only the first behaviour.
- A recurring bug class (see #166: `update` without `where` passed every test because the test database did not load `safeupdate`) — is the test environment now as strict as production?

In one: a new SQL function, policy or grant without a `supabase/tests` case for who must **not** be able to call it; a new page without a spec, or with a spec that only checks it renders; a spec that passes without the feature (it asserts on the seed, not on the change); no WebKit run for what is used in Telegram or on iPhones.
