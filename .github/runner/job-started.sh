#!/usr/bin/env bash
# The runner runs this before every job (ACTIONS_RUNNER_HOOK_JOB_STARTED in the
# Dockerfile). A GitHub-hosted runner gives every job a new machine; this one
# gives it what can be made new here — an empty workspace and an empty /tmp.
# A runner of our own keeps both between jobs, and a job would find there what
# the one before it left: the checkout of another workflow with its partial
# clone and sparse paths (full-run-due.yml), node_modules, a build; and the
# temporary files of a thousand jobs would fill the disk.
set -euo pipefail

if [ -n "${GITHUB_WORKSPACE:-}" ] && [ -d "$GITHUB_WORKSPACE" ]; then
  # sudo: for what a step of an earlier job wrote there as root.
  find "$GITHUB_WORKSPACE" -mindepth 1 -delete 2> /dev/null \
    || sudo -n find "$GITHUB_WORKSPACE" -mindepth 1 -delete
fi

# Not the pipes and locks the runner's own .NET processes keep in /tmp.
find /tmp -mindepth 1 -maxdepth 1 -user "$(id -un)" \
  ! -name '.dotnet' ! -name 'clr-debug-pipe-*' ! -name 'dotnet-diagnostic-*' \
  -exec rm -rf {} + 2> /dev/null || true
