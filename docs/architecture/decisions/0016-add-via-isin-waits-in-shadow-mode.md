# 16. `add` via ISIN waits in shadow mode until its model step is measured

## Date

2026-12-03

## Status

**Accepted**, amends [ADR 0013](0013-shadow-mode-per-pair.md), amended by [ADR 0018](0018-measure-the-step-a-pair-rests-on.md) (the way back is shadow mode only)

## Deciders

* Mari (author)

## Context

ADR 0013 lets a pair run alone with 3 correct labelled examples or 60 agreements in shadow mode. The two bars are far apart:
by the rule of three, 3 examples bound the error rate at 100%, 60 agreements at 5%. `add` via ISIN ran alone on the first
bar, with 4 labelled examples (75% bound), and it is the costliest mistake: a wrong `add` shows up for every client and
takes an engineer to clean up (`docs/volumes.md`).

What makes the ISIN path safe is its structure: the ISIN, its check digit and the lookups are tested code. The one step that
can go wrong is the model reading a name or a share class that contradicts the ISIN. Only 2 labelled requests
(`isin_name_conflict`) and 1 stress case (S9) check that step. The job also runs on datasets it was never evaluated on.

## Proposal

### Proposal A: Keep `add` via ISIN on, point to the structure

Leaves the costliest decision running alone on a step that 3 cases check.

### Proposal B: `add` via ISIN in shadow mode, `map` and `reject` via ISIN stay on

A person approves each `add`; the review screen says the job would have approved it, and `npm run shadow:report` counts the
agreements. The pair goes back to `on` with 60 agreements and no disagreement (about a week of traffic), or with a labelled
set that measures the conflict step directly.

## Decision

Proposal B. The job handles 15 of 50 requests alone instead of 24: about 5 of the 24.3 weekly hours instead of 14, until the
pair earns its place back.

## Enforced by

`src/autoapprove.ts` (the pair's mode), `tests/autoapprove-evidence.test.ts`, `tests/pipeline.test.ts` (an `add` that
loses the race to another is still turned into a `map` when the pair is on).
