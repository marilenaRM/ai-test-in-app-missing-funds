# Decision log

The choices made after the first version, in order, with what prompted each one and what backs it. The reasoning
behind each lasting rule is in its ADR (`docs/architecture/decisions/`); the runs that measured each step are in
[runs.md](runs.md). Times are UTC.

## What prompted the changes

A review of the first version (2026-12-01) found three gaps:

1. The split between what runs alone and what waits for a person was not justified well enough: questions to the client
   were approved automatically beyond what the evaluation showed. Nothing should be approved automatically beyond what
   the evaluation proves.
2. Some questions to the client were wrong, and the evaluation did not check them.
3. The link between the automation and its business value was thin: the quality of the model's output, the time and money
   saved.

Each change below answers one of these points (F1, F2, F3).

A second review, of the repository after choices 1 to 12, held it to those three points again and found:

| Finding | Why it had to change | Choices |
| --- | --- | --- |
| The test enforced 3 labelled examples while the README argued a 5% bound; `map` and `reject` via ISIN ran alone on the weak bar, and the test would have let `add` via ISIN back on | The same gap named in F1, one level down: the rule that was checked was not the rule that was defended | 13 to 17 |
| Questions were checked for form only, against what the job itself read; the known wrong question (S12) was still wrong | F2 named wrong questions; a check that cannot see a wrong language or a missing candidate does not answer it | 18, 19 |
| No figure on what the model reads, on the risk at the measured miss rate, or on the prepared proposals | F3 named the quality of the model's output and the value | 20, 21 |
| An evaluation on another dataset replaced the evidence file; the evidence was not tied to the prompt or the model | The job must run on a dataset it has not seen, and the code keeps changing | 16, 22 |
| The README gave 8 retried RefData errors to job run R10; its sandbox calls show 2 (8 over R8 to R10) | A figure must match the run it cites | corrected in `runs.md`; the README now cites R28 |

## Choices

| # | When | Choice | Why | Rejected alternative | Backed by |
| --- | --- | --- | --- | --- | --- |
| 1 | 2026-12-02 | Questions to the client meet the same evidence bar as any other decision; none runs alone today (F1, F2) | A question reaches the client; no question path had more than 2 labelled examples; the stress set produced a wrong one (S12) | Keep the exemption and drop only the paths with a known error | ADR 0012, `tests/autoapprove-evidence.test.ts` |
| 2 | 2026-12-02 | A wrong or unneeded question weighs 3 in the cost of mistakes, not 1 or 2 (F2) | The ranking of mistakes contradicted the decision about what runs alone | Keep the weights and explain the gap | ADR 0014, `tests/score.test.ts` |
| 3 | 2026-12-02 | Every reply is checked on all 50 requests: first name, language, ISIN quoted, no advice, manual-asset line, conflict described as found (F2) | A right decision with a wrong reply still reaches the client wrong. The check caught req_d77b9d: an ISIN unknown to RefData was described as "another fund" | Check decisions only | `evals/replies.ts`, `tests/reply-check.test.ts` |
| 4 | 2026-12-02 | Each pair on the list is `on` or `shadow`; a shadow pair approves nothing and counts the reviewer's agreements (F1) | 3 to 6 labelled examples bound the error rate at 50 to 100% (rule of three); 60 agreements without a disagreement bring it to 5% | Every pair in shadow by default (I kept the rule of 3 as the default at that point) | ADR 0013, `npm run shadow:report` |
| 5 | 2026-12-03 | `add` via ISIN goes to shadow mode; `map` and `reject` via ISIN stay on (F1) | 4 labelled examples (75% bound) on the costliest mistake, and the model step it rests on was checked by 3 cases | Keep it on and point to the structure of the ISIN path | ADR 0016 |
| 6 | 2026-12-03 | The committed logs and stress output are rerun on a fresh sandbox (F1) | The only job run in `logs/` predated choice 1 and approved 35 requests alone; the stress output still marked questions `[AUTO]` | Leave the old evidence and explain it in the README | runs R8 to R10 |
| 7 | 2026-12-03 | Each evaluation run records whether the model or its cache answered; a run with an error exits 1 and keeps `latest.json` (F3) | The stability claim could not be checked; a run with an invalid key exited 0 and replaced the file that backs the auto-approval list | Keep the claim and rerun by hand when asked | ADR 0017, runs R11 to R14, R17, R18 |
| 8 | 2026-12-03 | The README gives the value and the risk in figures: model cost per week, decisions that run alone per week, wrong ones the 5% bound allows (F3) | The automation had hours saved but no cost and no risk attached | Hours saved only | README, runs R10, R17 |
| 9 | 2026-12-03 | `reject` via ISIN is not split by reason; the shared model step is measured instead (F1) | The reason is computed by tested code from RefData fields; splitting would put every reject in shadow without new information. The step that can go wrong is the model reading a name or class that contradicts the ISIN, shared by `map`, `add` and `reject` | Split by reason (`liquidated` has 1 example) and put `reject` in shadow | decided 2026-12-03, after the review of `main` |
| 10 | 2026-12-03 | A conflict set measures that step: 40 messages written against RefData's records, labelled before the run (F1, F3) | The labelled set has 2 conflicts and the stress set 1: too few to say anything about the step | Wait for shadow mode on real traffic | `npm run eval:conflicts`, run R16 |
| 11 | 2026-12-03 | `add` via ISIN stays in shadow mode after the conflict set (F1) | 18/18 conflicts caught still bounds the miss rate at 17%, and written messages are cleaner than real ones; the bar is 5% | Switch it back on after 40/40 | run R16, ADR 0016 |
| 12 | 2026-12-03 | Every run's sandbox calls are committed, one commit per run | Acme reads `logs/` to see how the job behaves; each figure in the README should point to the calls behind it | One commit for all logs | `git log -- logs/` |
| 13 | 2026-12-03 | The conflict set grows to 63 conflicts before anything else changes (F1) | A second review found the test enforced 3 examples while the README argued 5%; 18 conflicts bound misses at 17%, and `map` and `reject` via ISIN ran alone on that | Argue from the structure of the ISIN path | run R20: 3 conflicts missed |
| 14 | 2026-12-03 | On the ISIN path, a name that fits another fund better than the ISIN's own is a conflict (F1) | The three misses were weak forms of another fund's name, treated as unknown to RefData: a wrong `map` sent without review | Lower the matching threshold for every name | `src/decide.ts`, `tests/decide.test.ts`, run R21 |
| 15 | 2026-12-03 | A fix written from failed cases is checked on fresh cases, and the outcome is fixed in advance: one miss puts `map` and `reject` via ISIN in shadow mode (F1) | The cases a rule was fixed on prove nothing about it | Count the three fixed cases as passes | commit 34ba00f (written before the run), run R21: 17/17 and 12/12 |
| 16 | 2026-12-03 | A pair runs alone on a measured step: 3 labelled examples and, on the ISIN path, 60 conflicts with none missed, from the current prompt and model; `add` via ISIN only through shadow mode (F1) | The test let `add` via ISIN be switched back on and did not look at which prompt produced the evidence | Every pair in shadow mode until 60 agreements | ADR 0018, `tests/autoapprove-evidence.test.ts` |
| 17 | 2026-12-03 | `map` and `reject` via ISIN stay on (F1) | 80 of 80 conflicts caught on the current prompt bound misses under 4%, and a miss needs a message that carries a conflict (2 of 30 with a valid ISIN) | Shadow mode for both: nothing would run alone | runs R21, R25 |
| 18 | 2026-12-03 | A question set carries its own labels: decision and reason, language, what the reply must mention (F2) | The reply checks compare a reply with what the job itself read, so a misread language or a question that names no candidate passed | More reply checks on the 50 requests | `npm run eval:questions`, runs R22, R26 |
| 19 | 2026-12-03 | A name that fits several funds is asked as `ambiguous`, naming them (S12); prompt `extract-v2` answers in French when the message has no word in either language and keeps an index as a name; the matcher finds a brand that is not written first (F2) | Stress case S12 and the three misses of R22 | Leave them as known mistakes, since questions wait for a person | runs R23, R24, R26; two questions still wrong |
| 20 | 2026-12-03 | What the model reads is scored field by field (F3) | The evaluation scores decisions: a misread field that changes none stays invisible | Trust the decisions | `npm run eval:extraction`, run R27 |
| 21 | 2026-12-03 | The README counts the risk from the measured miss rate and the share of messages that carry a conflict, and gives the saving on prepared proposals as an assumption (F3) | "Up to 4 wrong maps a week at 5%" cited a bound those pairs had never reached; the largest saving had no figure at all | Keep the 5% figure | README, runs R25, R28 |
| 22 | 2026-12-03 | An evaluation on another dataset's labels leaves `evals/results/latest.json` alone | On another dataset it would have replaced the evidence behind the auto-approval list and blocked the next commit | Let the last run win | `evals/run.ts` |
| 23 | 2026-12-04 | The project is anonymised for public use: the company is the fictional Acme, the reference data service RefData; the brand name inside prompt `extract-v2` changed with it, and its fingerprint was updated without a new version | Nothing else in the prompt changed, and a new version would have retired the evidence behind the auto-approval list | Bump to `extract-v3` and run every evaluation again | `tests/prompt.test.ts`; the recorded runs used the original name: rerun `eval`, `eval:conflicts`, `eval:questions` and `eval:extraction` to confirm |
| 24 | 2026-12-15 | A second model orders the unlabelled requests that changed between two runs, most suspect first (`npm run eval:triage`) | AGENTS.md has a person read every changed unlabelled request: on a new dataset there can be many. The judge orders that reading and never counts as evidence (ADR 0018): a model checking a model can share its blind spots | Let the judge's agreement replace the reading, or count toward the 60 | `evals/judge.ts`, `evals/triage.ts`, run R34 |
| 25 | 2026-12-15 | A proposal records the searches that found nothing (`No RefData instrument for <ISIN>`, `No earlier request from this client`) and, on a conflict question, the RefData record the name conflicts with | The judge could not tell "not found" from "not looked up", and neither can a reviewer: the policy asks the proposal to carry the evidence | Leave the rationale alone to say it | `src/decide.ts`, `src/review-server.ts`, runs R33 to R35 |

## Still open

- Two questions of the question set are still wrong (Q31, Q34): both ask for the ISIN where a better question exists.
- The conflict, question and stress sets are written messages: cleaner than real ones. Real traffic in shadow mode is
  what confirms them.
- The extraction labels cover the 50 queue messages only, where the model reads every field right: they do not measure
  harder messages.
- The shadow tally is not blind: the reviewer sees what the job would have done, and a rejection for wording counts as a
  disagreement about the decision.
- The time a person saves on a prepared proposal is not measured: the one-minute review in the README is an assumption.
- The hourly cost of operations and the cost of a mistake in euros are not in the problem statement: figures to ask operations for.
