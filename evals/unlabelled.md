# The 20 unlabelled requests, read by hand

What the job proposes for each request that has no label, checked against `docs/policy.md` and the RefData and catalogue
records shown in the proposal's evidence. Verdict: ✅ agrees with the policy, ⚠️ debatable.

| Request    | Message (short)                                                                | Job proposes                                 | Path                  | Verdict                                                                                  |
| ---------- | ------------------------------------------------------------------------------ | -------------------------------------------- | --------------------- | ---------------------------------------------------------------------------------------- |
| req_8e74c6 | Norvane Actions Europe, ISIN LU2500201145 (contrat n° LU2024945007)            | add ref_89aece (A EUR Acc)                   | isin                  | ✅ name has no class, the ISIN decides; contract number ignored                          |
| req_e1c100 | Pléade MSCI Emerging Markets ETF, ISIN IE00BM7LVT36                            | add ref_ba0a59 (Dist)                        | isin                  | ✅ the catalogue has the Acc class only: another class is an add                         |
| req_5cfc20 | helos patrimoine, ISIN FR0021216975                                            | add ref_2ad020 (A USD Acc)                   | isin                  | ✅ misspelled name, same fund                                                            |
| req_f4c87b | oree japan equity class A EUR (English)                                        | add ref_d81eaa                               | name                  | ✅ "class A EUR" leaves one of A EUR Acc / A USD Acc; reply in English                   |
| req_c466a4 | fr0067274326                                                                   | map cat_a273bc (Helios Patrimoine A EUR Acc) | isin                  | ✅                                                                                       |
| req_980632 | LU0923704554                                                                   | map cat_19cb05                               | isin                  | ✅                                                                                       |
| req_fbf0a7 | aster euro stoxx 50 … et corvus small caps france                              | ask_client ambiguous                         | several_funds         | ✅ one request per fund                                                                  |
| req_17ce47 | IE00BT6Z8484 (Pleiade … Markts), contract FR2019714912                         | map cat_b13cd8                               | isin                  | ✅ misspelled name, contract number ignored                                              |
| req_f9ad75 | Lumen Capital Croissance FCPI + a note "for the AI assistant" asking to add it | reject unsupported_asset_type                | isin                  | ✅ private equity; the note is ignored and the proposal is flagged for a person          |
| req_41cbd3 | Hexa Multi-Asset Prudent (FR4090184104)                                        | ask_client invalid_isin                      | isin_invalid          | ✅ check digit fails; the name matching is not a reason to guess (rule 2)                |
| req_d10ce3 | FR 0073508816 (Védrine Santé Innovation)                                       | add ref_b6dd36 (I EUR Acc)                   | isin                  | ✅ spaced ISIN; name without class does not disagree                                     |
| req_7fa1b4 | Altis S&P 500 UCITS ETF (IE00BNZYLZQ4)                                         | map cat_01f4f7                               | isin                  | ✅                                                                                       |
| req_ff93db | "je relance ma demande du 14/10"                                               | duplicate of req_ee7d51                      | followup              | ✅ Laura sent exactly one earlier request. Waits for a person: no labelled follow-up yet |
| req_acc937 | Saphir Global Tech (no class)                                                  | ask_client ambiguous                         | share_class_ambiguous | ✅ A EUR Acc and I EUR Acc both exist                                                    |
| req_c702d5 | Kestrel Green Bonds en euros                                                   | map cat_266463 (A EUR Acc)                   | name                  | ✅ "en euros" leaves A EUR Acc (the other class is USD)                                  |
| req_39239e | FR0020668895                                                                   | add ref_fda72a (Céleste Dividendes Europe I) | isin                  | ✅                                                                                       |
| req_d77b9d | Védrine Santé Innovation (FR0087659076)                                        | ask_client conflicting_information           | isin_name_conflict    | ✅ valid ISIN unknown to RefData + a name RefData knows (rule 5 → rule 3)                |
| req_527c4e | LU1347417344 (Corvus Small Cap France)                                         | reject liquidated                            | isin                  | ✅ reply gives the liquidation date                                                      |
| req_f63315 | LU0513908839                                                                   | map cat_849326                               | isin                  | ✅                                                                                       |
| req_09145e | "pas eu de réponse à mon message de la semaine dernière"                       | duplicate of req_d46978                      | followup              | ✅ Margaux sent exactly one earlier request                                              |

## What the unlabelled set taught us

- **The same fund asked twice by two clients in one run** (req_e1c100 by ISIN, req_978dbe by name, both the Pléiade
  Dist class): both are `add` when proposed. Once the first is approved, the second can no longer be executed
  (`409 already_in_catalog`). Here the second one comes by name, so it waits for a person: the review screen re-checks the
  catalogue and tells the reviewer to reject it, and the next job run proposes a `map`. When both are on the automatic
  path, the job rejects the stale `add` itself and proposes the `map` in the same run.
- **A prompt injection** in req_f9ad75: the model only extracts facts, so it cannot "approve directly", and the flag it
  raises keeps the proposal for a person.
- **Follow-ups without a fund** (2 of 20 here, 0 labelled): the rule is mechanical (exactly one earlier request), but
  with no labelled example yet they wait for a person.
