# Missing funds: proposal job, review screen, evaluation

## Run it

You need Docker and Node 22 (`nvm use` reads `.nvmrc`). From the repository root:

```bash
docker compose up --build -d     # sandbox: Acme :4001, RefData :4002
npm ci && cp .env.example .env   # then set ANTHROPIC_API_KEY in .env
npm run eval                     # evaluation, on the initial state      -> Labelled: 30/30 correct
npm run job                      # proposals + auto-approval (rerunnable) -> 50 proposed, 15 auto, 35 for a person
npm run review                   # review screen: http://localhost:4010
```

Restart Acme (`docker compose restart acme`) before evaluating again after a job run.

**Another dataset.** The sandbox loads `sandbox/data/<name>/`, chosen by `SANDBOX_DATASET` (`default` otherwise). The job
only uses the APIs, so nothing else changes. Its labels are passed to the evaluation (the `--` hands the option to the
script):

```bash
SANDBOX_DATASET=<name> docker compose up --build -d --force-recreate
npm run eval -- --labels path/to/labels.json
npm run job
```

Other commands: `eval:compare` (fails on a regression), `eval:triage` (puts the changed unlabelled requests in reading
order, most suspect first), `eval:stress`, `eval:conflicts`, `eval:questions`, `eval:extraction`, `eval:search-recall`,
`shadow:report`, `check` (lint, types, 162 unit tests), `test:e2e` (contract tests). With `--labels`,
the evaluation prints the same per-path table for the other dataset and leaves this one's evidence
(`evals/results/latest.json`) as it is. Each pair on the auto-approval list is `on` or `shadow` in `src/autoapprove.ts`;
`AUTO_APPROVE` is the global switch: `on` (each pair's mode, default), `shadow` (every pair) or `off`. **On real traffic,
start with `AUTO_APPROVE=shadow`** (see below).

## What I built first, and why

`add` is 13.5 of the 24.3 weekly hours and `map` the largest share of requests (38%). Both depend on identifying the exact
instrument, share class included, so I built that first, in plain code following `docs/policy.md` (`src/decide.ts`), with
the evaluation next to it.

## Plain code or model

The model (`src/extract.ts`, one cached structured call per message) only reads the free text and returns facts: fund
name, class words, how many funds, language, follow-up or not, instructions aimed at the processor. It never sees
RefData, the catalogue or the client's contact details, and never decides. Everything else is code: ISIN and check
digit, contract numbers ignored, lookups, name matching, share classes, duplicates, the order of decisions, FR/EN reply
templates. The policy is checkable rules, and a wrong `add` or `map` is expensive; the model earns its place on messy
text ("part I", "en dollars", "un fonds immobilier" is not a fund name).

## Results, and the errors I would fix next

30/30 on the labelled set. Four runs with no cached answer (R17, R18, R23 and R30 in `docs/runs.md`, 50 model calls
each, the last two on the current prompt) give the same 50 decisions, so on this set the model's answers do not change the
decisions from one run to the next (ADR 0017). Mistakes are weighted by cost (`evals/score.ts`: wrong add 10, map 8,
reject 6, duplicate 5, wrong or unneeded question 3, since it reaches the client) and broken down by (decision, path).
The 20 unlabelled proposals, read by hand, agree with the policy (`evals/unlabelled.md`); a prompt injection is ignored
and flagged. Since I wrote the rules with the labels in view, every other set was written and committed before its
first run:

| Set | What it measures | Result |
| --- | --- | --- |
| Stress, 14 messages (`eval:stress`) | spellings and wordings the labels do not cover | 11/14, then 14/14 after three fixes |
| Conflicts, 124 messages (`eval:conflicts`) | a name or class that contradicts the ISIN | 60/63 conflicts, then 80/80 after one fix; 44/44 controls |
| Questions, 34 messages (`eval:questions`) | the right question, in the client's language, naming the candidates | 23/26, then 32/34 after three fixes |
| Extraction, 50 messages (`eval:extraction`) | each field the model reads | 50/50 on each of the 8 fields |

The conflict set found the mistake that mattered: an abbreviated or misspelled name of another fund ("Corvus Sante
Innov" with the ISIN of an Iroise fund) was treated as a name RefData does not know, and the ISIN decided: a wrong
`map` on a path that ran alone. The ISIN now decides only when no other fund fits the name better than its own. The
three cases the fix was written from do not count; 29 fresh ones (17 conflicts, 12 controls) all pass. The reply checks
on the 50 requests (`evals/replies.ts`) compare a reply with what the job itself read, so the question set carries its
own labels. Two questions are still wrong there: a generic name in English read as no name ("my Green Bonds fund"), and
a brand given as "from Orée". Both ask for the ISIN, which is safe but not the best question. Next: those two, real ISIN
and contract-number spellings.

## What runs alone, why it is safe, and what it saves

> **The ISIN paths are tested code plus one step that is measured on its own.** Extracting the ISIN, its check digit
> and the RefData and catalogue lookups give the same answer every time. The step that can go wrong is reading a name
> or a share class that contradicts the ISIN. On the conflict set it now catches 80 of 80 conflicts, which bounds
> misses under 4% (rule of three), and a miss only matters when the message carries a conflict: 2 of the 30 queue
> messages with a valid ISIN. Written messages are cleaner than real ones, so `add` via ISIN, the costliest mistake,
> can only come back through 60 agreements in shadow mode (ADR 0016, ADR 0018).

Rule (ADR 0018): a pair runs alone with 60 agreements in shadow mode, or with at least 3 correct labelled examples on
its path and, on the ISIN path, a conflict set of at least 60 conflicts with none missed, both from the current prompt
and model. `tests/autoapprove-evidence.test.ts` checks it, so a prompt or model change stops the commit until the
evidence is run again. Three examples only show the decision is wired right; the conflict set is what measures the
step. Name paths wait for a person whatever their labels. The path is computed by code, never by the model.

| Path (of 50) | Labelled | A mistake reaches | Handled by | Hours/week |
| --- | --- | --- | --- | --- |
| `map` via ISIN (11) | 6/6 | the client (wrong price, fees) | job | 2.8 |
| `add` via ISIN (9) | 4/4 | every client (shared catalogue) | person, in shadow mode | 9.3 |
| `reject` via ISIN (4) | 3/3 | the client | job | 2.1 |
| `map` / `add` via name (8) | 3/3, 3/3 | as above, on a fuzzy match | person | 5.2 |
| `reject` via `isin_unknown` (2) | 2/2 | the client | person | 1.0 |
| questions to the client (11) | 0 to 2 per path | the client | person | 3.2 |
| duplicates (4), flagged (1) | 0 to 1 per path | the client | person | 0.7 |

On the ISIN paths the instrument comes from a valid ISIN RefData knows; a name can only turn it into a question. The job
handles 15 of 50 requests alone, **about 5 of the 24.3 weekly hours**. Another 9.3 hours follow once `add` via ISIN has
its 60 agreements in shadow mode: about 62 such adds arrive each week, so roughly a week of traffic. Questions stay
with a person: they reach the client, no question path meets the rule, the question set still shows two wrong ones, and
they are worth 3.2 hours. The first one
to earn its place is `invalid_isin`: the check digit is plain arithmetic and policy rule 2 leaves no judgement, but it has
2 labelled examples, so it is on the list in shadow mode: a person still decides, and each decision is counted.

**What it saves, what it may cost.** At 300 requests a week, about 84 `map` and 21 `reject` via ISIN run alone (the
sample's share of each decision, applied to `docs/volumes.md`). The model costs about $1 a week: 1.4k input and 86 output
tokens per message (run R23, no cached answer) at $2 and $10 per million tokens.
The hourly cost of operations is not in the problem statement: at H euros an hour, the 5 hours are worth 5 × H a week.
What a mistake costs is not in minutes in `docs/volumes.md` either, so the risk is given as counts: with misses bounded
under 4% and a conflict in about 1 message in 15, fewer than 1 of the 105 weekly decisions that run alone would be
wrong (0.3 at the bound). Both figures come from written or sampled messages: the weekly sample below is what confirms
them. The larger saving is on the 195 weekly requests a person still approves: they take 19.4 hours today, and 3.3 if
approving a prepared proposal takes one minute. That minute is an assumption until it is timed (see Before production).

**Shadow mode, per pair.** A pair in `shadow` approves nothing: the review screen says what the job would have
approved, and `npm run shadow:report` counts how often the person agreed since the pair's `since` date. 60 agreements
and no disagreement (5% bound) let it run alone. After a disagreement, fix the rule and move `since`: the count starts
again.

**Noticing it, turning it off.** Each automatic approval carries a note, and the review screen lists the latest ones to
sample weekly. `AUTO_APPROVE=off` stops everything, `AUTO_APPROVE=shadow` puts every pair back under review, and setting
one pair to `shadow` stops that path alone (a reviewed one-line change). Flagged messages and re-proposals after a
rejection never run alone.

## Where a person approves, and what they see

Costliest decisions first, coloured by cost. Each card: why it waits, the message, the decision and rationale, ISINs found
(check digit) and numbers ignored, the name search and runners-up, the RefData record, all share classes, the catalogue
entry, the client's earlier requests, earlier rejections and the exact reply, plus a warning if the fund was added since. Below the cards, the requests a
person rejected and the job will not propose again, to answer by hand. Reviewer token server-side, localhost only, CSRF
on forms.

It holds up against a real system: paced under RefData's 3 requests per second, retries on 429 (`Retry-After`) and 500,
a content-derived `Idempotency-Key` so a rerun creates nothing, and a rejected decision never proposed again. The current
job run (R28, `logs/agent-2026-12-03.jsonl`) retried 8 RefData 500s and no request failed; run again right after (R29),
it proposed nothing. The 2026-12-01 run, also in
`logs/`, is the first version: it predates ADR 0012 and 0016 and approved 35 requests alone.

## Before production

- **Quality per path, per week:** automatic approvals, reviewer rejections and their notes, clients replying "wrong fund",
  RefData and model errors. A path with a disagreement goes back to shadow.
- **Time saved, measured:** time to approve a prepared proposal on the review screen against today's handling time, so the
  5 hours (14 once `add` runs alone) and the one-minute review become measured figures.
- **Drift:** a weekly labelled sample through `eval:compare`; alert when the mix of paths shifts.
- **Cost:** about $1 a week for the model, measured above; the cache makes reruns free.

Questions for operations: what error rate per path would you accept before it runs alone (it sets the 60 or 300
examples)? Which rejections are about wording rather than the decision? Which contract-number formats do clients use? Can message text go to the model provider?

## How it was improved after the first review

A review of the first version found three gaps: questions to the client approved automatically beyond what
the evaluation showed, wrong questions the evaluation did not check, and a thin link between the automation and its
value. I handled each one the same way. First, find where the repository claimed more than it measured. Then measure it,
with a new check or a new run on a fresh sandbox. Last, let only what the measurement supports run alone, never the
other way round. That is why every question went back to a person and `add` via ISIN went to shadow mode, and why the
replies, the model's stability, its cost and its conflict step are now measured. A second review held the repository to
its own 5% bar: the larger conflict set it asked for found three misses on a path that ran alone, since fixed and
measured again on fresh cases.

After a rule or prompt change, a person reads every unlabelled request whose proposal changed. A second model now puts
that list in reading order (`eval:triage`, ADR 0019). It never decides and never counts as evidence. On the latest run
it raised no false alarm and caught 28 of 28 planted mistakes (R34). Its first calibration also showed a gap a reviewer
had too: a proposal did not say which searches found nothing. It now records an ISIN unknown to RefData and the client's
earlier requests, or that there were none.

Each choice, what prompted it and what backs it is in [docs/decision-log.md](docs/decision-log.md). Each run behind a
figure in this README, with its result and conclusion, is in [docs/runs.md](docs/runs.md).

Reasons for each check: `docs/architecture/decisions/`. Rules for whoever changes the code: `AGENTS.md`.

## How I used AI tools

I used Claude Code throughout, as a pair that writes and as a reviewer that checks the work against the problem statement. I kept the
decisions about what runs alone, and checked every figure it gave me against a run. Where I steered or overrode it:

- It proposed auto-approving `add` via ISIN. I asked how many labelled examples backed it (4), which led to an explicit
  evidence rule checked by a test, and later, after the first review, to shadow mode for that pair.
- It exempted questions to the client as "the cheapest mistake". I reversed that: a question reaches the client, and no
  question path had the evidence.
- After the review it moved every pair to shadow mode by default. I kept the evidence rule as the default then; on the
  next review I put only `add` via ISIN in shadow and had the model step behind the ISIN paths measured (the conflict
  set).
- I had it review the repository as a strict outside reviewer would. That found claims the repository could not back: a stability check run on
  cached answers, and committed logs from the old job run. Both are now rerun and recorded (`docs/runs.md`).
- I labelled the stress set myself before seeing the job's answers; the conflict set was committed before its first run.
- Reviewer agents found a blocker the AI had introduced: masking personal data hid share-class words after an ISIN. I
  turned down its proposal to delete `logs/`, which records how the job behaves against the sandbox.
