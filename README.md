# Tourricon

Source code of [tourricon.com](https://tourricon.com) — a marketplace of tours in Kyrgyzstan.

**Copyright © 2026 Zhantai Daniiarov (Жантай Данияров). All rights reserved.**
The code, database schema, migrations, functions, texts and design in this repository were created by Zhantai Daniiarov, founder of Tourricon, who holds the exclusive rights to them as the author. Highland Haven LLC (ОсОО «Хайленд Хэйвен») operates tourricon.app under a licence agreement with the author. The repository is proprietary and not open source: see [LICENSE](LICENSE). Keeping the code on GitHub does not grant anyone a licence to copy, fork, modify or run it.

## Technology stack

[![Mind map of the Tourricon technology stack: frontend, build and edge, delivery platforms, database, external services, tests and CI/CD](docs/images/stack-mindmap.webp)](docs/stack-mindmap.html)

The interactive version is [docs/stack-mindmap.html](docs/stack-mindmap.html): search, collapsible branches, and for every node a description with the files behind it. It is one self-contained file that loads nothing from the network. GitHub shows its source rather than the page, so open it from a local copy of the repository:

```sh
open docs/stack-mindmap.html        # macOS; xdg-open on Linux, start on Windows
```

The numbers on the map (routes, migrations, tests, documents) are a snapshot of 29 November 2026.

## Development

You need [bun](https://bun.sh) and Node.js 20+.

```sh
bun install
bun run dev      # http://localhost:8080
bun run build    # .output/ — a Cloudflare Worker with static assets
bun run lint
```

- **Build, deploy, variables, database:** [docs/deploy.md](docs/deploy.md) (in Russian, like the rest of `docs/`).
- **Android app (Google Play):** [docs/android-app.md](docs/android-app.md).
- **Browser tests on a local copy of the database:** [e2e/README.md](e2e/README.md).
- **Rules for changes:** [AGENTS.md](AGENTS.md).

Every push to `main` is built and deployed to tourricon.com.
