# 8. Minimise the personal data sent to the model and written to logs

## Date

2026-12-01

## Status

**Accepted**

## Deciders

* Mari (author)

## Context

The model reads the client's message, hence it leaves the company for a third-party API. It needs the fund, not the person (GDPR data minimisation).

## Proposal

### Proposal A: Send the message as is

Simplest; ships names, emails, phone numbers for no benefit.

### Proposal B: Mask what identifies the person before the model

The client's first name (known from the request), emails, phone numbers and IBANs are masked (`src/redact.ts`); ISINs stay. Our logs carry ids and decisions, never message text.

## Decision

Proposal B. Contract numbers stay visible to the model so it can tell them from fund ISINs; asking operations whether that is acceptable is in the README.

## Enforced by

`tests/redact.test.ts`.
