# 17. Record in each evaluation run whether the model answered

## Date

2026-12-03

## Status

**Accepted**, amends [ADR 0009](0009-evaluate-by-cost-and-path-and-compare-runs.md)

## Deciders

* Mari (author)

## Context

ADR 0009 says the model's stability was checked by running the evaluation without cache (3 runs, 50 identical
decisions). The run files did not say whether the cache answered, the extraction cache is on by default, and the recorded
runs were minutes apart: the claim cannot be checked from the repository. An evaluation where every request failed (an
invalid API key) also exited 0 and replaced `evals/results/latest.json`, which backs the auto-approval list.

## Proposal

### Proposal A: Keep the claim, rerun by hand when asked

Nothing in the repository tells a reader which runs measured the model.

### Proposal B: Count in the extractor, write it in the run file

`CachedModelExtractor.stats` counts cached answers, model calls and tokens; `npm run eval` writes them in the run file
(`extraction`) and prints them. A run with an error exits 1 and leaves `latest.json` as it was.

## Decision

Proposal B. A stability claim cites run files whose `extraction.cache_hits` is 0. Until two such runs are committed, the
README says stability is not shown. The token counts of a cold run also measure the model's cost.

## Enforced by

`tests/extract.test.ts` (the counts), `evals/run.ts` (exit code, `latest.json` kept on error).
