# 3. Validate API responses and our own proposals with schemas

## Date

2026-12-01

## Status

**Accepted**

## Deciders

* Mari (author)

## Context

RefData returns `null` fields and fails at random; Acme refuses malformed proposals with a 400 at best, and at worst accepts one that is wrong (a reply on a duplicate, evidence over 10 KB, an unknown reason code).

## Proposal

### Proposal A: Trust the payloads

Silent failures far from their cause.

### Proposal B: Zod at both boundaries

`parseResponse()` on every response (`src/apis.ts`), and `ProposalInputSchema` checks each proposal against Acme's and the policy's rules before it is sent.

## Decision

Proposal B. A proposal that breaks the contract fails its request only; the request stays open and the job reports it.

## Enforced by

`tests/contract.test.ts`, the contract tests against the sandbox (`npm run test:e2e`), Biome `noExplicitAny`.
