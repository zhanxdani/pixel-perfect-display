# The project's own GitHub Actions runner (README.md here; docs/testing.md,
# «Свой раннер»): the checks and the deploys run on a machine of the owner's,
# and GitHub counts no minutes for them.
#
# The official runner image is Ubuntu 24.04 — the system of the GitHub-hosted
# `ubuntu-24.04` the workflows were written for — with the runner, git and a
# `runner` user who may sudo. Added here: what the hosted image has and a job
# uses before any setup step (Node, gh, psql), a PostgreSQL server for the
# job's throwaway database (postgres.sh: a job has no service container here),
# and the system libraries of Playwright's Chromium and WebKit.
#
# `latest`, not a version: GitHub stops sending jobs to a runner several
# releases behind, and the runner updates itself between two builds anyway.
FROM ghcr.io/actions/actions-runner:latest

USER root
# The locale of a GitHub-hosted runner: the order of a `sort` or of a glob in a
# script is the same on both.
ENV LANG=C.UTF-8

# PostgreSQL 16, the version of the `postgres:16` service, without a cluster:
# postgres.sh makes a new one for every job, in the locale of that image.
RUN set -eux; \
    apt-get update; \
    apt-get install -y --no-install-recommends gh locales openssl postgresql-common procps xz-utils zstd; \
    sed -ri 's/#(create_main_cluster) .*$/\1 = false/' /etc/postgresql-common/createcluster.conf; \
    apt-get install -y --no-install-recommends postgresql-16; \
    locale-gen en_US.UTF-8; \
    rm -rf /var/lib/apt/lists/*

# Node, the newest of this major, checked against the sums nodejs.org
# publishes: `node --test`, e2e/support/plan.mjs and
# scripts/migrations-applied.mjs run on the runner's own Node, and so does the
# `npx wrangler` of Deploy (22.12 or newer).
ARG NODE_MAJOR=22
RUN set -eux; \
    case "$(dpkg --print-architecture)" in \
      amd64) arch=x64 ;; \
      arm64) arch=arm64 ;; \
      *) echo "no Node build for this architecture"; exit 1 ;; \
    esac; \
    base="https://nodejs.org/dist/latest-v${NODE_MAJOR}.x"; \
    cd /tmp; \
    curl -fsSLO "$base/SHASUMS256.txt"; \
    file="$(awk -v end="-linux-$arch.tar.xz" 'index($2, end) { print $2 }' SHASUMS256.txt)"; \
    curl -fsSLO "$base/$file"; \
    grep " $file\$" SHASUMS256.txt | sha256sum -c -; \
    tar -xJf "$file" -C /usr/local --strip-components=1 --no-same-owner \
      --exclude='*/CHANGELOG.md' --exclude='*/LICENSE' --exclude='*/README.md'; \
    rm -f "$file" SHASUMS256.txt; \
    node --version; \
    npm --version

# The system libraries of Playwright's browsers. The e2e job still asks for
# them at the version of e2e/package-lock.json (`playwright install
# --with-deps`, .github/actions/e2e): with these in the image that is a few
# seconds of apt finding them installed, and a newer Playwright that wants one
# more library gets it there.
RUN set -eux; \
    npx --yes playwright@latest install-deps chromium webkit; \
    rm -rf /var/lib/apt/lists/* /root/.npm

# What outlives a container, each in a volume of compose.yml: the registration
# of the runner, and the browsers Playwright downloads.
RUN install -d -o runner -g runner /home/runner/state /home/runner/.cache /home/runner/.cache/ms-playwright

COPY entrypoint.sh /usr/local/bin/runner-entrypoint
COPY job-started.sh /usr/local/bin/runner-job-started
# The files may have come through Windows: no CRLF, and the right to run.
RUN set -eux; \
    sed -i 's/\r$//' /usr/local/bin/runner-entrypoint /usr/local/bin/runner-job-started; \
    chmod 755 /usr/local/bin/runner-entrypoint /usr/local/bin/runner-job-started
# The runner runs this before every job.
ENV ACTIONS_RUNNER_HOOK_JOB_STARTED=/usr/local/bin/runner-job-started
# `docker compose logs` shows what the owner reads — «Listening for Jobs»,
# «Running job» — and not the runner's diagnostics, which the official image
# prints there: those go to /home/runner/_diag and are kept for a week.
ENV ACTIONS_RUNNER_PRINT_LOG_TO_STDOUT=0 \
    RUNNER_LOGRETENTION=7 \
    WORKER_LOGRETENTION=7

USER runner
WORKDIR /home/runner
ENTRYPOINT ["/usr/local/bin/runner-entrypoint"]
