# 13. Shadow mode per pair before it runs alone

## Date

2026-12-02

## Status

**Accepted**, amends [ADR 0002](0002-auto-approve-on-code-computed-paths.md) and [ADR 0012](0012-questions-to-the-client-wait-for-a-person.md), amended by [ADR 0016](0016-add-via-isin-waits-in-shadow-mode.md) and [ADR 0018](0018-measure-the-step-a-pair-rests-on.md) (what an `on` pair needs)

## Deciders

* Mari (author)

## Context

After ADR 0012, the pairs that run alone are `map`, `add` and `reject` on the `isin` path, with 6, 4 and 3 labelled examples, all correct. The rule of 3 examples fits the limited data of this case, but by the rule of three it still allows a true error rate of 50%, 75% and 100% at 95% confidence on the model step. A wrong `add` lands in the catalogue every client shares (`docs/volumes.md`). Some pairs that do not have the labels yet, such as `ask_client` on `isin_invalid` (2 examples), should be able to build evidence on real traffic, without any risk, and be switched one at a time.

## Proposal

### Proposal A: One global switch

`AUTO_APPROVE=shadow` for everything. Cannot run `map` alone while `add` is measured, and a pair without labels can never be measured since it is not on the list.

### Proposal B: A mode per pair in the list, a global switch on top

Each pair in `src/autoapprove.ts` is `on` or `shadow`, with a `since` date. A `shadow` pair approves nothing: the review screen says the job would have, the person decides as usual, and each decision on that pair from `since` on is counted (approved = agreement, rejected = disagreement). The list stays in code, reviewed in pull requests and checked by a test, rather than in an environment variable that would bypass that test.

## Decision

Proposal B. An `on` pair needs 3 correct labelled examples, or `SHADOW_TARGET` (60) agreements and no disagreement in the committed `evals/shadow/latest.json` counted since its current `since` (5% bound). A `shadow` pair needs no evidence. One disagreement means reading the case, fixing the rule and moving `since` to that day, which restarts the count. `AUTO_APPROVE` stays the global switch: `on` (each pair's own mode), `shadow` (every pair in shadow), `off`.

## Enforced by

`tests/autoapprove-evidence.test.ts` (an `on` pair needs labels or the tally), `tests/decide.test.ts` (`needsPerson` per pair, `shadowTally` and `since`), `tests/pipeline.test.ts` (nothing approved in shadow mode) and `tests/config.test.ts`.
