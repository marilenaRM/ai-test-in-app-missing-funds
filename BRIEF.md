# Problem statement: missing funds

Acme is a fictional wealth-tracking app. This repository solves one of its operations problems end to end: the company,
its services and its data are synthetic.

## The problem

About 300 times a week, a client writes in because a fund they hold cannot be found in the app. A person in operations
reads each message, looks the fund up in **RefData** (the market reference data service), checks whether it is already
in the Acme **catalogue**, decides what to do, and replies to the client. It takes about 24 hours of work a week.

The goal is an agent that does the repetitive part, without letting anything wrong reach the catalogue or the client.

## The sandbox

Two services, started with `docker compose up --build`:

- **Acme** (`http://localhost:4001`): the request queue, the catalogue, and proposals. An agent proposes a decision, a
  reviewer approves it, and only then is it executed.
- **RefData** (`http://localhost:4002`): fund and ETF reference data. Read-only, shared by many teams, and it behaves like
  it (rate limits, transient errors).

| Service | URL | Authentication |
| --- | --- | --- |
| Acme, as the agent | http://localhost:4001 | `Authorization: Bearer acme-agent-token` |
| Acme, as a reviewer | http://localhost:4001 | `Authorization: Bearer acme-reviewer-token` |
| RefData | http://localhost:4002 | `X-API-Key: refdata-sandbox-key` |

Each service also has a read-only console in the browser (http://localhost:4001 and http://localhost:4002), to see the
queue, the proposals, the catalogue and the reference data the way operations does. Acme keeps its state in memory:
`docker compose restart acme` starts again from the initial queue and catalogue. Every call to the sandbox is written to
`logs/`.

Inputs:

- **[docs/policy.md](docs/policy.md)**: how operations decides today. It is the spec.
- **[docs/volumes.md](docs/volumes.md)**: weekly volumes, handling times, and what a mistake costs.
- **[data/labels.json](data/labels.json)**: the right decision for 30 of the 50 requests in the queue. The other 20 are not
  labelled.
- **API specs**: [sandbox/openapi/acme.yaml](sandbox/openapi/acme.yaml) and
  [sandbox/openapi/refdata.yaml](sandbox/openapi/refdata.yaml), also served at `/openapi.yaml` by each service.

## What is built

1. **A job** that goes through the open requests and creates one proposal per request through the Acme API: the decision,
   the fields it needs, a rationale and evidence for the reviewer, and the reply to the client. Running it twice creates
   nothing twice.
2. **A review screen** for operations: the pending proposals, with what a reviewer needs to decide quickly, and buttons to
   approve or reject them with the reviewer token.
3. **An evaluation** of the job against `data/labels.json`: how it does, and which mistakes matter.
4. **Auto-approval**: the proposals the evaluation shows the job always gets right are approved on their own, with a note
   saying so. Everything else waits for a person.

## Constraints

- **APIs only.** `sandbox/data/` stands for the inside of someone else's system: the job never reads it, and must work
  against a dataset it has not seen.
- `sandbox/` is the simulated environment and is not changed by the job's code.
- Nothing wrong may reach the catalogue or a client: when the job is not sure, it asks the client or leaves the decision
  to a person.
- It must hold up against a real system: errors, rate limits, reruns.
