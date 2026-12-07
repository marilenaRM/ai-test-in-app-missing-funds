# 6. Contract-test the API clients against the sandbox

## Date

2026-12-01

## Status

**Accepted**

## Deciders

* Mari (author)

## Context

Unit tests run against in-memory fakes of Acme and RefData. If a fake drifts from the real API (pagination, a field, a status code), every test stays green while the job breaks.

## Proposal

### Proposal A: Check by hand

Forgotten under time pressure.

### Proposal B: Read-only contract tests without the model

`tests/e2e/apis.e2e.ts` runs our clients and schemas against the running sandbox: pagination, ISIN lookup, search, share classes, rate limit.

## Decision

Proposal B, in the CI `e2e` job.

## Enforced by

`npm run test:e2e`.
