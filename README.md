# Tourricon

Source code of [tourricon.com](https://tourricon.com) — a marketplace of tours in Kyrgyzstan.

**Copyright © 2026 Zhantai Daniiarov (Жантай Данияров). All rights reserved.**
The code, database schema, migrations, functions, texts and design in this repository were created by Zhantai Daniiarov, founder of Tourricon, who holds the exclusive rights to them as the author. Highland Haven LLC (ОсОО «Хайленд Хэйвен») operates tourricon.com under a licence agreement with the author. The repository is proprietary and not open source: see [LICENSE](LICENSE). Keeping the code on GitHub does not grant anyone a licence to copy, fork, modify or run it.

## Maps of the project

**New here, a person or an AI agent? Start with the [project tree](docs/project-tree.md)** (in Russian). It says what Tourricon consists of, what is open to people today, how the parts are connected and where each one lives in the code: every section with its addresses, files, tables, functions, flag, document and tests. `node scripts/project-tree.mjs` checks that it still matches the repository.

Two mind maps show the same as pictures: what the site is built from, and what it does for people.

**Technology stack** — frontend, build and edge, delivery platforms, database, external services, tests and CI/CD.

[![Mind map of the Tourricon technology stack](docs/images/stack-mindmap.webp)](docs/stack-mindmap.html)

**Product** — roles, the tourist's and the organizer's path around a booking, community, services, apps, trust and moderation.

[![Mind map of the Tourricon product: roles and the path of a booking](docs/images/product-mindmap.webp)](docs/product-mindmap.html)

Each picture has an interactive version, [docs/stack-mindmap.html](docs/stack-mindmap.html) and [docs/product-mindmap.html](docs/product-mindmap.html): search, collapsible branches, and for every node a description with the files behind it. Each is one self-contained file that loads nothing from the network. GitHub shows its source rather than the page, so open it from a local copy of the repository:

```sh
open docs/product-mindmap.html      # macOS; xdg-open on Linux, start on Windows
```

The pages and the pictures are written by `node scripts/mindmap.mjs` from the data in `docs/mindmaps/`; how to change a map or add one — [docs/mindmaps/README.md](docs/mindmaps/README.md). The numbers on the stack map (routes, migrations, tests, documents) are a snapshot of 22 December 2026; `node scripts/project-tree.mjs --numbers` counts them again.

## Development

You need [bun](https://bun.sh) and Node.js 22 (`.nvmrc`).

```sh
bun install
bun run dev      # http://localhost:8080
bun run build    # .output/ — a Cloudflare Worker with static assets
bun run lint
```

- **Build, deploy, variables, database:** [docs/deploy.md](docs/deploy.md) (in Russian, like the rest of `docs/`).
- **Android app (Kotlin, an APK to install by hand):** [docs/android-app.md](docs/android-app.md).
- **iOS app (App Store):** [docs/ios-app.md](docs/ios-app.md); the native app plan and the rules for parallel work — [docs/ios-native-plan.md](docs/ios-native-plan.md).
- **Feature flags, rolling a feature out to the staff, a share of visitors, everyone:** [docs/flags.md](docs/flags.md).
- **Browser notifications (Web Push): keys, events, the push-notify function:** [docs/push.md](docs/push.md).
- **Weather (MET Norway) and the best season on the tour page:** [docs/weather.md](docs/weather.md).
- **Browser tests on a local copy of the database:** [e2e/README.md](e2e/README.md).
- **The site's error log (browser and server errors in the project's own database):** [docs/errors.md](docs/errors.md).
- **The «System health» dashboard (`/admin/health`: queues, workers, pg_cron, errors, alerts):** [docs/health.md](docs/health.md).
- **Rules for changes:** [AGENTS.md](AGENTS.md).
- **Plan of the «Отели» section (hotels, yurts, campsites in place of «Дом кочевника»):** [docs/hotels-plan.md](docs/hotels-plan.md).
- **Improvement plan and task specs (one task per session and pull request):** [docs/improvement-plan.md](docs/improvement-plan.md).
- **Claude without needless approvals (auto mode, what always asks), for the owner's computers and the cloud:** [docs/claude-auto.md](docs/claude-auto.md).

Every push to `main` is built and deployed to tourricon.com.
