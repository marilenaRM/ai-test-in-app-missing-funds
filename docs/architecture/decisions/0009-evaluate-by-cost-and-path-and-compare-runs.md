# 9. Evaluate by cost and by path, and compare runs in code

## Date

2026-12-01

## Status

**Accepted**, amended by [ADR 0014](0014-weigh-questions-by-what-reaches-the-client.md) and [ADR 0017](0017-record-whether-the-model-answered.md)

## Deciders

* Mari (author)

## Context

30 labelled requests, 20 unlabelled. Accuracy alone hides what matters: a wrong `add` costs far more than an unneeded question, and auto-approval needs to know which kinds of cases are reliable. The labels were all visible while writing the rules, so no holdout exists.

## Proposal

### Proposal A: One accuracy number

Says nothing about cost or about which cases to automate.

### Proposal B: Cost-weighted mistakes, a (decision, path) table, run comparison, hand review of the unlabelled set

Mistakes are ranked by cost (`evals/score.ts`); the per-path table backs the auto-approval list; `npm run eval:compare` fails when a labelled request that was right becomes wrong; `evals/unlabelled.md` records the hand review that stands in for a holdout.

## Decision

Proposal B. The model's stability is checked by running the evaluation without cache (3 runs, 50 identical decisions).

## Enforced by

`tests/score.test.ts`, `npm run eval:compare`.
