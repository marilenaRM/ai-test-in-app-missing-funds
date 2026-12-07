# 15. Protect main locally, version the ruleset, guard Claude Code sessions

## Date

2026-12-02

## Status

**Accepted**, amends [ADR 0010](0010-run-the-checks-in-git-hooks-and-a-hardened-ci.md)

## Deciders

* Mari (author)

## Context

ADR 0010 left server-side branch protection "for when the repository exists". The repository now exists, private on GitHub Free, where rulesets are not enforced. A Claude Code session could also skip the git hooks (`--no-verify`, `core.hooksPath`) or read `.env`.

## Proposal

### Proposal A: Wait for GitHub Pro or a public repository

`main` stays open to a direct push in the meantime.

### Proposal B: Refuse direct pushes locally, version the ruleset, guard Claude Code

The `pre-push` hook refuses a push to `main`. `.github/rulesets/protect-main.json` holds the server-side rule (pull request, resolved threads, the CI checks green, no force push), ready to apply. In Claude Code sessions, `.claude/settings.json` denies reading `.env` and editing the hooks, and `.claude/hooks/git-guard.mjs` and `env-guard.mjs` refuse commands that skip the hooks or read `.env`.

## Decision

Proposal B. A person can still bypass the local hooks; the CI repeats every check.

## Enforced by

`.githooks/pre-push`, `.github/rulesets/protect-main.json`, the hooks' truth tables in `.claude/hooks/tests/`.
