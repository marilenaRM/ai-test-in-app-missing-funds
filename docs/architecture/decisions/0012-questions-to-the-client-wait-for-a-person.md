# 12. Questions to the client wait for a person

## Date

2026-12-02

## Status

**Accepted**, amends [ADR 0002](0002-auto-approve-on-code-computed-paths.md), amended by [ADR 0013](0013-shadow-mode-per-pair.md) (a pair in shadow mode needs no evidence)

## Deciders

* Mari (author)

## Context

ADR 0002 lets a (decision, path) pair be approved automatically when the evaluation's per-path table backs it; the code sets that bar at 3 labelled examples on the path, all correct (`MIN_EXAMPLES` in `src/autoapprove.ts`). Questions to the client (`ask_client`) were exempt from that bar, on the grounds that an unneeded question is the cheapest mistake (weight 1 in `evals/score.ts`). All six question paths were approved automatically.

That exemption did not hold up:

* A question reaches the client. A wrong or needless one costs their trust and a second exchange; it is cheap only for us.
* No question path had more than 2 labelled examples, and `followup` had none.
* The stress set produced a wrong question (S12, `name_unknown`) that would have gone out unreviewed.
* Questions save the least time: 3.2 of 24.3 weekly hours (`docs/volumes.md`).

## Proposal

### Proposal A: Keep the exemption, drop only the paths with a known error

Leaves 0 to 2 examples behind every other question, which is no evidence at all.

### Proposal B: One evidence bar for every decision

`ask_client` meets the same rule as `map`, `add` and `reject`. No question path meets it today, so every question waits for a person.

## Decision

Proposal B. The six `ask_client` pairs leave the list in `src/autoapprove.ts`. A question path may come back only with the same evidence as any other pair.

## Enforced by

`tests/autoapprove-evidence.test.ts` (every pair on the list, questions included, needs the same evidence) and `tests/decide.test.ts` (`needsPerson` sends a question to a person).
