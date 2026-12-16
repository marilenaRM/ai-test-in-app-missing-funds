# Missing-fund job: rules for whoever changes this code (human or AI)

Each rule says what it prevents and how it is enforced. The reason behind each lives in an ADR
(`docs/architecture/decisions/`); `tests/harness.test.ts` fails if a cited ADR does not exist.

## Who decides

- **The policy is code** (`src/decide.ts`); the model only extracts facts from the message (`src/extract.ts`).
  Enforced by: `tests/decide.test.ts`, `npm run eval`. ADR 0001.
- **Auto-approval reads only what code computed** (decision, path, flags), from the list in `src/autoapprove.ts`.
  A pair runs alone only on evidence from the current prompt and model: at least 3 labelled examples on its path, all
  correct, and on the `isin` path a conflict set of at least 60 conflicts with none missed; or 60 agreements in shadow
  mode. `add` via ISIN only by the shadow route. Enforced by: `tests/autoapprove-evidence.test.ts`,
  `tests/pipeline.test.ts`. ADR 0002, ADR 0018.
- **A question to the client meets the same evidence bar as any other decision**: no exemption for `ask_client`. Today no
  question path meets it, so every question waits for a person.
  Enforced by: `tests/autoapprove-evidence.test.ts`. ADR 0012.
- **Each pair on the list is `on` or `shadow`.** A `shadow` pair approves nothing and its agreements are counted from its
  `since` (`npm run shadow:report`). Enforced by: `tests/autoapprove-evidence.test.ts`, `tests/decide.test.ts`. ADR 0013.
- **A fix written from a failed case needs fresh cases.** The cases a rule was fixed on no longer count as evidence: write
  new ones, commit them, then run. ADR 0018.

## Data in and out

- **Every API response goes through a schema; every proposal through `ProposalInputSchema`.** No `any` on external data.
  Enforced by: `tests/contract.test.ts`, Biome `noExplicitAny`. ADR 0003.
- **HTTPS outside localhost, TLS verification on.** Enforced by: `tests/config.test.ts`. ADR 0007.
- **The model never sees the first name the request gives, nor an email, phone number or IBAN; logs never hold message text.**
  Enforced by: `tests/redact.test.ts`. ADR 0008.

## Changing the prompt or the rules

- **Bump `PROMPT_VERSION` on every prompt change, `JUDGE_PROMPT_VERSION` on every judge prompt change.**
  Enforced by: `tests/prompt.test.ts`. ADR 0004, ADR 0019.
- **Run `npm run eval` before and after, on a fresh sandbox (`docker compose restart acme`), then `npm run eval:compare`:
  no labelled request may go from right to wrong.** Read every changed unlabelled request: `npm run eval:triage` puts
  them in reading order, and never counts as evidence (ADR 0019). Then run `eval:conflicts`,
  `eval:questions` and `eval:extraction` again: their results are tied to the prompt. ADR 0009, ADR 0018.
- **The fakes follow the real APIs.** Enforced by: `npm run test:e2e`. ADR 0006.

## Writes

- **Running the job twice creates nothing twice; a decision a person rejected is never proposed again,** and the review
  screen lists those requests so someone answers them by hand.
  Enforced by: `tests/pipeline.test.ts`, `tests/review.test.ts`. ADR 0011.

## Before a commit

`npm run check` (lint, types, unit tests) runs in the pre-commit hook, `npm run ci` in pre-push, and both in the CI.
Never skip them (`--no-verify`). For Claude Code sessions this is enforced by the `git-guard` hook
(`.claude/hooks/`, see `.claude/README.md`); a human can still bypass locally, and the CI repeats every check. ADR 0005, ADR 0010,
ADR 0015.
