# 19. A second model orders the reading of changed requests, and never counts as evidence

## Date

2026-12-15

## Status

**Accepted**, amends [ADR 0009](0009-evaluate-by-cost-and-path-and-compare-runs.md)

## Deciders

* Mari (author)

## Context

ADR 0009 has a person read every unlabelled request whose proposal changed between two runs. On a new dataset that list
can be long, and nothing says which ones to read first. A second model can read a proposal against `docs/policy.md`,
but a model checking a model can share its blind spots, and ADR 0018 accepts only labels, the conflict set or shadow
agreements as evidence.

## Proposal

### Proposal A: Keep the reading unordered

Nothing changes; the person reads the list in request order.

### Proposal B: A judge that replaces the reading

The judge's agreement closes a request. That is a model checking a model, with no bound on its misses.

### Proposal C: A judge that orders the reading

`npm run eval:triage` lists the changed unlabelled requests most suspect first (`breaks_policy`, `unsure`,
`follows_policy`). The judge is another model than the extractor's. It reads the masked message, the decision and what
the job found in RefData and the catalogue. It does not see the rationale, the path, the flags or the extractor's
reading. `--calibrate` measures it on the latest run and on planted mistakes.

## Decision

Proposal C. The person still reads every request; the exit code ignores the judge, and its verdicts never count toward
the auto-approval evidence. Its prompt is versioned like the extractor's (`JUDGE_PROMPT_VERSION`).

The first calibration also showed that a proposal did not record the searches that found nothing: a proposal now says
when RefData does not know the ISIN and what the client's earlier requests were about, so neither the judge nor a
reviewer has to guess "not found" from "not looked up".

## Enforced by

`tests/judge.test.ts` (masking, what the judge does not see, unanswered calls), `tests/prompt.test.ts` (judge prompt
version), `tests/decide.test.ts` (searches that found nothing in the evidence).
