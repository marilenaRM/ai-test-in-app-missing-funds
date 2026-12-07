# 11. Make the job safe to run twice and after a rejection

## Date

2026-12-01

## Status

**Accepted**

## Deciders

* Mari (author)

## Context

The job runs on a schedule against a real system: it may crash halfway, be run twice, or meet a request a reviewer sent back. Running it twice must create nothing twice, and the policy forbids proposing again a decision a reviewer rejected.

## Proposal

### Proposal A: A local ledger of what was sent

Breaks when two machines run the job.

### Proposal B: Server-side state + content-derived Idempotency-Key

Only `open` requests without a pending proposal are proposed; each POST carries a key derived from the proposal's content, so a retried request replays; a 409 is skipped; a decision a person rejected is never proposed again, another one says what changed and goes to a person.

## Decision

Proposal B. The job's own rejection after `already_in_catalog` does not count as a person's: the request comes back as a `map` in the same run.

## Enforced by

`tests/pipeline.test.ts`.
