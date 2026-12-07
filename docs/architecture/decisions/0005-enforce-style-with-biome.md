# 5. Enforce lint and formatting with Biome

## Date

2026-12-01

## Status

**Accepted**

## Deciders

* Mari (author)

## Context

Code written quickly by several hands (and AI tools) drifts in style, and `any` on external data creeps back.

## Proposal

### Proposal A: ESLint + Prettier

Two tools, several configs.

### Proposal B: Biome

One dev dependency, one config: lint, format, import order, `noExplicitAny` as an error.

## Decision

Proposal B, in `npm run check`, the pre-commit hook and the CI.

## Enforced by

`npm run lint`.
