# 18. A pair runs alone on a measured step, not on three examples

## Date

2026-12-03

## Status

**Accepted**, amends [ADR 0013](0013-shadow-mode-per-pair.md) and [ADR 0016](0016-add-via-isin-waits-in-shadow-mode.md)

## Deciders

* Mari (author)

## Context

ADR 0013 lets a pair run alone with 3 correct labelled examples, and says in the same breath that 3 to 6 examples allow an
error rate of 50 to 100%. The test enforced the weak bar, the README argued the strong one (5%):

* `map` and `reject` via ISIN ran alone on 6 and 3 examples, while `add` via ISIN, which rests on the same step, was put in
  shadow mode for that reason (ADR 0016).
* The test would have let `add` via ISIN be switched back on (4 examples), and it did not look at which prompt or model
  produced the evidence.
* ADR 0016 named a second way back for `add` ("a labelled set that measures the conflict step") without a size, and the
  README set it at 60 caught conflicts, which no test knew.

A larger conflict set then showed the gap was real: of 63 written conflicts, 3 were missed (an abbreviated or misspelled
name of another fund was treated as a name RefData does not know). On the pairs that ran alone, each would have been a
wrong `map` or `reject` sent without review.

## Proposal

### Proposal A: Every pair in shadow mode until 60 agreements

Safe, but nothing runs alone on the day the job starts, and it ignores what can be measured before real traffic.

### Proposal B: Labels check the wiring, a written set measures the step, real traffic decides the costliest pair

On the `isin` path the lookups and the decision that follows are tested code; the step that can go wrong is reading a name
or a class that contradicts the ISIN. A pair on that path may be `on` with 3 correct labelled examples (the decision after
the identification is wired right) **and** a conflict set of at least 60 conflicts with none missed (5% bound on misses,
rule of three), both produced by the current prompt and model. Otherwise it needs 60 agreements in shadow mode. `add` via
ISIN can only take the shadow route: a wrong add reaches every client, and written messages are cleaner than real ones.

## Decision

Proposal B. `CONFLICT_TARGET` and `SHADOW_ONLY` in `src/autoapprove.ts`. A missed conflict is handled like a disagreement
in shadow mode: read it, fix the rule, and write fresh cases before the next run, since the cases a fix was written from no
longer count. A prompt or model change makes the evidence stale until the evaluation and the conflict set are run again.

The bound is on missed conflicts, not on wrong decisions: a wrong decision also needs the message to carry a conflict
(2 of the 30 queue messages with a valid ISIN).

## Enforced by

`tests/autoapprove-evidence.test.ts` (labels and conflict set, current prompt and model, `add` via ISIN on the shadow route
only), `npm run eval:conflicts`.
