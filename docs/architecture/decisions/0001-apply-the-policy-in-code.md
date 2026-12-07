# 1. Apply the policy in code; the model only reads the message

## Date

2026-12-01

## Status

**Accepted**

## Deciders

* Mari (author)

## Context

The policy (`docs/policy.md`) is a sequence of checkable rules: ISIN check digit, RefData and catalogue lookups, share classes, the order of five decisions. A wrong `add` pollutes a catalogue shared by every client; a wrong `map` makes a client track the wrong price.

## Proposal

### Proposal A: An agent loop where the model calls tools and decides

Flexible, but the same input can give different decisions, nothing is unit-testable, and a prompt injection in a client message reaches the decision maker.

### Proposal B: Rules in code, the model extracts facts from the free text

`src/decide.ts` applies the rules; `src/extract.ts` returns only the fund name, class words, language, number of funds, "follow-up without a fund" and "instructions to the assistant". Deterministic and testable; the model is used where text is messy.

## Decision

Proposal B. Client replies are templates too: reviewers cannot edit them, so they must never advise or promise.

## Enforced by

`tests/decide.test.ts` (one test per policy rule), the evaluation (`npm run eval`).
