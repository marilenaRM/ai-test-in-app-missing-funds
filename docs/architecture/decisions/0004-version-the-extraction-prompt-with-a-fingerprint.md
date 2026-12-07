# 4. Version the extraction prompt with a fingerprint

## Date

2026-12-01

## Status

**Accepted**

## Deciders

* Mari (author)

## Context

The extraction cache and the evaluation results are keyed by `PROMPT_VERSION`. Changing the prompt without bumping it would serve stale cached answers and make two runs look comparable when they are not.

## Proposal

### Proposal A: A rule in the README

Relies on memory.

### Proposal B: A fingerprint test

`tests/prompt.test.ts` maps each version to the SHA-256 of the prompt text and fails, printing the hash to add, when they disagree.

## Decision

Proposal B.

## Enforced by

`tests/prompt.test.ts`.
