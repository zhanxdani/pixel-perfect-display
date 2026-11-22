# Tourricon

Source code of [tourricon.com](https://tourricon.com) — a marketplace of tours in Kyrgyzstan.

**Copyright © 2026 Zhantai Daniiarov (Жантай Данияров). All rights reserved.**
The code, database schema, migrations, functions, texts and design in this repository were created by Zhantai Daniiarov, founder of Tourricon, who holds the exclusive rights to them as the author. Highland Haven LLC (ОсОО «Хайленд Хэйвен») operates tourricon.app under a licence agreement with the author. The repository is proprietary and not open source: see [LICENSE](LICENSE). Keeping the code on GitHub does not grant anyone a licence to copy, fork, modify or run it.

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
