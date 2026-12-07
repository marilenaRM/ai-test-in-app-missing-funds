# 7. Require HTTPS and TLS verification for API traffic

## Date

2026-12-01

## Status

**Accepted**

## Deciders

* Mari (author)

## Context

Client requests (first names, holdings) travel to Acme and RefData. A copied `.env` with an `http://` URL, or `NODE_TLS_REJECT_UNAUTHORIZED=0`, would send them in clear or to an unverified server.

## Proposal

### Proposal A: Document it

A README line does not stop a wrong `.env`.

### Proposal B: Validate at startup

`loadConfig()` refuses a non-HTTPS API URL except on localhost (the sandbox) and refuses to start with TLS verification off.

## Decision

Proposal B.

## Enforced by

`tests/config.test.ts`.
