# 2. Auto-approve per (decision, path), computed by code, never from the model

## Date

2026-12-01

## Status

**Accepted**, amended by [ADR 0012](0012-questions-to-the-client-wait-for-a-person.md) and [ADR 0013](0013-shadow-mode-per-pair.md)

## Deciders

* Mari (author)

## Context

Operations wants the job to approve what it always gets right, and nothing wrong may reach the catalogue or a client. Whatever drives auto-approval must not be something the model (or a client message) can influence.

## Proposal

### Proposal A: A model confidence score

Uncalibrated, and moved by the message itself.

### Proposal B: An allow-list of (decision, path) pairs

The path (`isin`, `name`, `isin_unknown`...) is set by code from how the instrument was identified. Each pair on the list is backed by the evaluation's per-path table; flags (instructions to the assistant) and a person's earlier rejection always send the proposal to a person.

## Decision

Proposal B, in `src/autoapprove.ts`. Kill switch: `AUTO_APPROVE=off`. Every automatic approval carries a note saying so.

## Enforced by

`tests/autoapprove-evidence.test.ts` (each pair that runs alone is backed by the evaluation), `tests/decide.test.ts` and
`tests/pipeline.test.ts` (`needsPerson`, kill switch, re-proposal after a person's rejection).
