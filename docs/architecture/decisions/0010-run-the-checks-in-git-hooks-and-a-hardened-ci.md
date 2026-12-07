# 10. Run the checks in git hooks and a hardened CI

## Date

2026-12-01

## Status

**Accepted**, amended by [ADR 0015](0015-protect-main-locally-and-guard-claude-code-sessions.md)

## Deciders

* Mari (author)

## Context

Checks only protect what runs them. A push without them, a dependency with a known vulnerability or a committed secret would go unnoticed.

## Proposal

### Proposal A: Local discipline

Nothing stops a push that skipped the checks.

### Proposal B: Versioned hooks + GitHub Actions on the same npm scripts

`pre-commit` runs `npm run check`, `pre-push` runs `npm run ci` (coverage thresholds, audit). The CI adds a secret scan, the contract tests against the sandbox and the evaluation on demand. Actions pinned by SHA with Dependabot, read-only token, `npm ci --ignore-scripts`, the model key scoped to one step.

## Decision

Proposal B. Server-side branch protection is left for when the repository exists.

## Enforced by

`.githooks/`, `.github/workflows/ci.yml`.
