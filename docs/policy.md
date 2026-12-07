# Missing fund requests: operations policy

Clients write to us when a fund or ETF they hold cannot be found in Acme. For each request, operations makes **one** of
five decisions, then replies to the client.

Two systems are involved:

- **RefData** is our market reference data: every instrument we know about, with its ISIN, share class, type and status.
- **Acme** holds the request queue and the **catalogue**: the instruments clients can already add to their portfolio.
  Every catalogue entry points to a RefData instrument.

## How to identify the instrument

1. **The ISIN decides.** If the message contains an ISIN, it identifies the instrument. Clients write ISINs in lowercase,
   with spaces or with punctuation around them: that is still an ISIN. Contract and client numbers can look like ISINs:
   they are not about the fund.
2. **Invalid ISIN.** If the ISIN fails its check digit, it is a typo. Ask the client to check it, **even if the fund name in
   the message seems to match**: a wrong guess means the client tracks the wrong asset.
3. **ISIN and name disagree.** If the message gives an ISIN and a fund name that point to different funds, ask the client.
   A name that is only abbreviated, misspelled or missing the share class does not disagree: the ISIN decides. Neither
   does a name RefData doesn't know at all. A name that states another share class of the same fund does disagree.
4. **No ISIN.** Use the name only if it identifies exactly one instrument, share class included. A fund often has several
   share classes (for example `A EUR Acc` and `I EUR Acc`) with different fees and prices: never pick one for the client.
   Clients rarely write the full class: a letter, a currency or an accumulation/distribution word ("part I", "en dollars",
   "capi") is enough when it leaves a single class.
5. **Not found.** A valid ISIN that RefData does not know is rejected, unless the message also names a fund that RefData
   does know: then ISIN and name disagree (rule 3). A name that matches nothing is a question to the client, since they may
   have misspelled it.
6. **One fund per request.** If a message is about several funds, ask the client to send one request per fund
   (`ask_client` with `ambiguous`).

## The five decisions

Identify the instrument first (above), then check the decisions in this order.

| Decision | When | Required fields |
| --- | --- | --- |
| `duplicate` | The **same client** already sent a request about the same instrument, whatever its status. Close it, no reply needed: the earlier request gets the answer. A follow-up that names no fund ("je relance ma demande") is a duplicate when the client sent exactly one earlier request. | `duplicate_of`: the earliest such request |
| `ask_client` | The instrument cannot be identified for sure (rules 2 to 6 above). | `reason_code`: `invalid_isin`, `conflicting_information`, `ambiguous` or `not_identified` |
| `reject` | The instrument is identified but cannot be added. | `reason_code`: `not_found`, `liquidated` or `unsupported_asset_type` |
| `map` | The instrument is **already in the catalogue**: the client did not find it. | `catalog_instrument_id` |
| `add` | The instrument is in RefData, active, supported, and not in the catalogue. | `refdata_instrument_id` |

- **Supported asset types** are `fund` and `etf`. Structured products and private equity are not supported.
- **Liquidated** instruments (status `liquidated` in RefData) are rejected. If an instrument is both liquidated and
  unsupported, use `liquidated`.
- **Share classes are different instruments.** If the catalogue has the `A EUR Acc` class of a fund and the client holds the
  `I EUR Acc` class, that is an `add`, not a `map`.
- Two different clients asking for the same fund are not duplicates: each gets their own answer.

Every decision also needs a `rationale` for the reviewer: what you found and why you decided. Reviewers read English and
French. Only the required fields above count for the decision: put anything else that helps the reviewer (the RefData
record of a rejected fund, for example) in `evidence`.

## Replying to the client

Every decision except `duplicate` needs a `client_reply`, sent when the proposal is approved.

- In the client's language (most write in French, some in English), using their first name, short and friendly.
- `add`: the fund is now available, and how to find it (its name and ISIN).
- `map`: the fund was already available, and how to find it.
- `ask_client`: one precise question, for example which share class, or the ISIN written on their statement.
- `reject`: why, in plain words. For a liquidated fund, give the date. For any reject, suggest tracking it as a manual asset,
  in these words or close to them: « Vous pouvez le suivre en l'ajoutant comme actif manuel. » Don't describe where to
  click: the screens change often.
- Never give investment advice, never comment on the fund itself, and never promise anything the decision doesn't do.

## Nothing happens without a person

Proposals do nothing until a reviewer in operations approves them. Approving executes the decision and sends the reply.
The reviewer needs to decide in a few seconds, so the proposal should carry the evidence: what was found in RefData and in
the catalogue, and why. Reviewers approve or reject as is: editing a proposal or its reply is out of scope.

After a rejection, the request is open again. Propose again only when something changed, and say what in the rationale:
for example, an `add` that failed because another client's `add` of the same fund was approved first is now a `map`.
Never propose the same decision a reviewer already rejected.
