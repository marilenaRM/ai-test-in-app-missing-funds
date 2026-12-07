# 14. Weigh questions by what reaches the client

## Date

2026-12-02

## Status

**Accepted**, amends [ADR 0009](0009-evaluate-by-cost-and-path-and-compare-runs.md)

## Deciders

* Mari (author)

## Context

ADR 0009 ranks mistakes by cost (`evals/score.ts`). The weights came from `docs/volumes.md`, which says an unneeded question only slows the answer down: a wrong question weighed 2, an unneeded one 1, the same as a wrong reason code. ADR 0012 then took every question off auto-approval because a question reaches the client. The scoring kept treating a mistake like stress case S12 (a wrong question) as one of the least serious.

## Proposal

### Proposal A: Keep the weights, explain the gap

The ranking of mistakes would still contradict the decision about what runs alone.

### Proposal B: Weigh a wrong or unneeded question by what reaches the client

Both go to 3: above a wrong reason code (1), well below a wrong reject (6), map (8) or add (10), which change what the client tracks or what every client sees.

## Decision

Proposal B. `wrong_ask` and `unneeded_ask` weigh 3. Labelled costs before this change are not comparable with those after it.

## Enforced by

`tests/score.test.ts`.
