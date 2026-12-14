# Runs

Every run that a figure in the README or a choice in [decision-log.md](decision-log.md) rests on: when, what, on which
state, what it showed, and where to find it. Times are UTC. Evaluations run on a freshly restarted sandbox
(`docker compose restart acme`), since the labels describe its initial state. Each run's sandbox calls are in `logs/`;
from 2026-12-03 on, each run has its own commit (`git log -- logs/`).

| Run | When | Command | Result | Conclusion | Files |
| --- | --- | --- | --- | --- | --- |
| R1 | 12-01 ~14:40 | `eval:stress` | 11/14 | Two misses fixed (ISIN with dashes, membership numbers taken for ISINs); S12 left | `evals/stress/before-fixes.txt` (commit 463b95d) |
| R2 | 12-01 15:23 | `eval` | 30/30, cost 0 | First recorded run | `evals/results/2026-12-01T15-23-13-377Z-extract-v1.json` |
| R3 | 12-01 15:25 | `eval` | 30/30, same 50 decisions as R2 | Read from the model's cache: says nothing about the model's stability (found 12-03, R11 to R14) | `evals/results/2026-12-01T15-25-38-008Z-extract-v1.json` |
| R4 | 12-01 ~15:25 | `eval:stress` | 13/14 | S12 still a wrong question (`not_identified` instead of `ambiguous`). Marked questions `[AUTO]`: the rule then | `evals/stress/after-fixes.txt` at commit 3a9a609 |
| R5 | 12-01 15:26 | `job` | 50 proposed, 35 approved alone, 15 for a person | The first version: every question approved alone | `logs/agent-2026-12-01.jsonl` (`job_finished`) |
| R6 | 12-02 22:10 | `eval` | 30/30, no reply issue | Replies checked on all 50 requests, after the conflict wording fix (req_d77b9d) | `evals/results/2026-12-02T22-10-40-214Z-extract-v1.json` |
| R7 | 12-02 22:20 | `eval` | 30/30, no reply issue | Same, after the per-pair modes | `evals/results/2026-12-02T22-20-06-923Z-extract-v1.json` |
| R8 | 12-03 10:35 | `eval`, `eval:compare` | 30/30, no regression against R7 | `add` via ISIN in shadow changes no decision, only who approves | `evals/results/2026-12-03T10-35-10-269Z-extract-v1.json`, commit 91b4291 |
| R9 | 12-03 10:35 | `eval:stress` | 13/14, no `[AUTO]` on any question | Stress output matches ADR 0012 | `evals/stress/after-fixes.txt`, commit 91b4291 |
| R10 | 12-03 10:35 | `job` | 50 proposed, 15 approved alone (11 `map`, 4 `reject` via ISIN), 35 for a person, 0 failed; 2 RefData 500s retried (8 over R8 to R10, corrected after the second review) | About 5 of the 24.3 weekly hours run alone; the flagged injection (req_f9ad75) waits for a person | `logs/agent-2026-12-03.jsonl`, commit 91b4291 |
| R11 | 12-03 10:50 | `eval` with an empty cache | 0/30: every request failed with a 401 (invalid API key), exit 0 | An evaluation that decided nothing passed and replaced `latest.json` | commit 46a18dc |
| R12 | 12-03 10:50 | same | same | Confirmed: the key, not the cache | commit aea13eb |
| R13 | 12-03 10:51 | same, after the fix | exit 1, `latest.json` unchanged | ADR 0017 holds | commit 364211b |
| R14 | 12-03 10:51 | `eval` | 30/30, 50 cached answers, 0 model calls | The run file now says the cache answered | `evals/results/2026-12-03T10-51-48-721Z-extract-v1.json`, commit 1890f08 |
| R15 | 12-03 12:21 | RefData searches (read-only) | 37 instruments, 11 fund families with several share classes | The records the conflict set was written from | commit d9c6a05 |
| R16 | 12-03 12:27 | `eval:conflicts` | 18/18 conflicts caught, 22/22 left to the ISIN, 40 model calls | The model step behind the ISIN paths works on written messages; 18 conflicts bound misses at 17%, so `add` via ISIN stays in shadow | `evals/conflicts/results/latest.json`, cases committed before the run (ff5290c), commit 562a14a |
| R17 | 12-03 12:29 | `eval` with an empty cache | 30/30, 50 model calls, 1.3k input and 86 output tokens per message | Measures the model's cost: about $1 a week | `evals/results/2026-12-03T12-29-23-782Z-extract-v1.json`, commit 4b23577 |
| R18 | 12-03 12:31 | `eval` with an empty cache | 30/30, the same 50 decisions as R17 and as the cached runs | The model's answers do not change the decisions from one run to the next, on this set | `evals/results/2026-12-03T12-31-08-317Z-extract-v1.json`, commit 0f23ca2 |
| R19 | 12-03 12:50 | RefData searches (read-only) | 37 instruments | The records the new conflict and question cases were written from | commit f25cff4 |
| R20 | 12-03 12:51 | `eval:conflicts`, 95 cases | 60/63 conflicts caught, 32/32 left to the ISIN, 55 model calls | Three misses (C79, C81, C82): a weak form of another fund's name was treated as unknown to RefData and the ISIN decided. A wrong `map` on a path that ran alone | cases committed before the run (b2d12e8), commit f25cff4 |
| R21 | 12-03 12:57 | `eval:conflicts`, 124 cases, after the fix | 80/80, 44/44; the 29 fresh cases 17/17 and 12/12 | The fix holds on cases it was not written from, and asks nothing where the name is the ISIN's own fund | fresh cases committed before the run (34ba00f), commit fccaaee |
| R22 | 12-03 13:01 | `eval:questions`, 26 cases | 23/26 | Q2 a generic name read as no name, Q16 a message with no word in either language answered in English, Q25 a brand written last asked for nothing | cases committed before the run (34ba00f), commit fccaaee |
| R23 | 12-03 13:04 | `eval` on `extract-v2`, no cached answer, then `eval:compare` | 30/30, 50 model calls, 1.4k input and 86 output tokens per message; none of the 50 decisions changed against R18 | The new prompt and matcher change no decision on the queue | `evals/results/2026-12-03T13-05-44-192Z-extract-v2.json`, commit e4edecc |
| R24 | 12-03 13:05 | `eval:stress` | 14/14 | S12 is now asked as `ambiguous`, naming the two funds | `evals/stress/after-fixes.txt`, commit e3c40ca |
| R25 | 12-03 13:06 | `eval:conflicts` on `extract-v2`, no cached answer | 80/80, 44/44, 124 model calls | The evidence behind `map` and `reject` via ISIN, from the current prompt | `evals/conflicts/results/latest.json`, commit 04c170b |
| R26 | 12-03 13:09 | `eval:questions`, 34 cases | 32/34; the 8 fresh cases 6/8 | Q31 ("my Green Bonds fund") and Q34 (brand given as "from Orée") still ask for the ISIN instead of the better question. Left as they are: a third round of fixes would need a third set | fresh cases committed before the run (a5c5a5a), commit c621cc7 |
| R27 | 12-03 13:10 | `eval:extraction` (offline, on R23) | 50/50 on each of the 8 fields | On the queue the model reads every field as labelled | `evals/extraction/results/latest.json`, labels committed before the comparison (3a8062a) |
| R28 | 12-03 13:11 | `job` | 50 proposed, 15 approved alone (11 `map`, 4 `reject` via ISIN), 35 for a person, 0 failed; 8 RefData 500s retried | Same split as R10 on the current rules | `logs/agent-2026-12-03.jsonl`, commit 032e24b |
| R29 | 12-03 13:11 | `job` again | 0 proposed, 0 approved, 35 still waiting | Running twice creates nothing twice | commit 3dfc631 |
| R30 | 12-03 13:20 | `eval` on `extract-v2`, no cached answer, then `eval:compare`, `eval:extraction` | 30/30, 50 model calls, the same 50 decisions as R23; extraction 50/50 on each field | Two runs of the current prompt agree with each other and with the runs of the first prompt | `evals/results/2026-12-03T13-22-39-557Z-extract-v2.json` |
| R31 | 12-10 | `eval:search-recall`, labelled queue only | 14 expected funds searched by name, 0 missing from RefData's top 10, 13 ranked first | A reranker would have nothing to fix on the queue; 14 cases bound the miss rate at about 21% | commit 21536df |
| R32 | 12-10 20:08 | `eval:search-recall` on `extract-v2`, labelled queue + conflict set + question set, no cached answer | 101 cases, 108 expected funds searched, 0 missing from the top 10 (96 at rank 1, 105 in the top 3), 85 model calls | No reranker: every expected fund is already returned, and a generic name's candidates sit within the top 5. 108 bound the miss rate at about 3%, on 37 instruments | this commit |
