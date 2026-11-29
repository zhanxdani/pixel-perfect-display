# Rules for changes

- **`main` is the live site.** Every push to it is built and deployed to tourricon.com (docs/deploy.md). Work in a branch, open a pull request, merge when the checks pass.
- **Do not rewrite published history:** no force-push, no rebase or amend of pushed commits.
- **Migrations.** New ones go to `supabase/migrations/` as `<timestamp>_cc_<what>.sql`. Applied files, `drizzle/migrations/` and the protected `cc` functions, triggers and policies are not edited: a change is a new migration.
- **`src/integrations/supabase/types.ts` is generated** from the migrations: `scripts/gen-types.sh` (docs/deploy.md, «Типы базы»). Do not edit it by hand; a pull request with a migration carries the file generated again — «Checks» compares.
- **After `create table`:** `revoke all … from anon, authenticated`, then the explicit grants (docs/dual-mode.md); the grants it keeps are listed in `supabase/tests/cc_grants_test.sql`.
- **Check before merging:** `bun run build`, `bun run lint`, `bun run format:check` (`bun run format` fixes), the SQL tests in `supabase/tests/` and the e2e tests the change touches (e2e/README.md). Anything that runs inside Telegram or on iPhones is checked in WebKit too. On a pull request the «Checks» workflow runs the lint, the formatting, the types, the build, the SQL tests and every e2e spec in Chromium (docs/deploy.md); WebKit is still run by hand.
- **Shared helpers are imported, not copied:** a call to a database function is `rpc` from `src/lib/rpc.ts`, the site's switches are `src/lib/siteFlags.ts`, and e2e helpers (`sql`, `rpcAs`, `runNotify`, …) live in `e2e/support/helpers.ts`. A helper another module needs moves there.
- **The code is proprietary** (LICENSE): it is not published or sent to outside services.
- **«Проверь здоровье репозитория»** (Repository Health Audit) reads the last merged pull requests together and reports what they break only in combination: docs/health-audit.md, `.claude/skills/health-audit/`. Its results live on the `health-audit` branch, never in `main`.
