# Taking an AI-powered application to production

Generic, provider-agnostic guide. Editable version:
[Claude doc](https://claude.ai/artifact/GtYzNu5jsDjAdVxqKUenrb). Version française :
[ai-production-guide.fr.md](ai-production-guide.fr.md).

## Overview

Taking AI to production is mostly about building everything around the model call: input and output format, versioned prompt, guardrails, caching, resilience, observability and evals.

```mermaid
flowchart LR
    E1["1. Input<br/>normalized and truncated,<br/>needed fields only"] --> E2["2. Input guardrails<br/>size, PII masked,<br/>injection detection"]
    E2 --> E3["3. Response cache<br/>key: prompt@v + model<br/>+ tenant + input"]
    E3 -- miss --> E4["4. Versioned prompt<br/>system, examples, RAG,<br/>then delimited input"]
    E4 --> E5["5. Model call<br/>pinned model, timeout,<br/>retry, circuit breaker"]
    E5 --> E6["6. Schema validation<br/>strict JSON → validated DTO<br/>failure: retry then fallback"]
    E6 --> E7["7. Business checks<br/>plausible values, existing<br/>IDs, no PII"]
    E7 --> E8["8. Routing<br/>low confidence or<br/>needs_human → human review"]
    E8 --> E9["9. Response<br/>cached if valid,<br/>escaped on display"]
    E3 -. hit .-> E9
    style E5 stroke-width:3px
```

A request goes through nine steps; a cache hit jumps straight to the response, and any non-compliant output is retried once, then falls back or goes to human review. Every step is traced (prompt and model version, tokens, cost, latency); offline, an eval set in CI blocks any new prompt below the threshold.

## 1. Scoping: use case, success criteria, model choice

An LLM call in production is a non-deterministic external dependency: treat it as an unreliable third-party service, not as a pure function.

- **A precise use case**: one task (classify, extract, summarize, draft), one input, one expected output. "An assistant that does everything" cannot be tested.
- **Measurable success criteria** before writing the prompt: target accuracy on a test set, acceptable p95 latency, max cost per request, tolerated refusal rate.
- **Do you really need AI?** A regex, a business rule or a classic search engine is cheaper, faster and deterministic. AI is justified when the input is free-form language or the rules cannot be written down.
- **Model choice**: start from the smallest model that reaches the threshold on the eval set. A larger model is justified only by a measurement.
- **Human in the loop**: decide upfront which decisions the AI makes alone, which it proposes, and which stay human (amounts, legal, irreversible).

## 2. Data format: structured inputs and outputs

The model must never return free text that the code parses with a regex: impose a JSON schema on it, and validate that schema on the application side.

**Input**

- Normalize before sending: UTF-8 encoding, strip useless HTML, controlled truncation (you cut, you don't let the API refuse).
- Clearly delimit user data in the prompt (XML tags `<document>…</document>`, or a dedicated block) to separate it from instructions.
- Send only the fields you need: fewer tokens, less data leakage.

**Output**

- Use the provider's *structured output* / *tool use* mode with a strict JSON schema (types, enums, required fields).
- Deserialize into a typed DTO, then validate (in Symfony: Serializer + Validator on a `readonly` DTO; in TypeScript: a Zod schema).
- Plan explicitly for "I don't know": a `confidence` field or an `unknown` enum value, rather than forcing the model to make things up.
- Version the output schema: a schema change = a new prompt version.

```json
{
  "category": "billing | technical | other",
  "summary": "string, 280 characters max",
  "confidence": "high | medium | low",
  "needs_human": true
}
```

JSON that fails validation = a failure, handled like an API error (retry once, then fallback).

## 3. Prompt: a versioned artifact, not a hard-coded string

The prompt is code: it lives in the repository, has a version, goes through review, and never ships without running against the eval set.

**Recommended structure**, from the most stable part to the most variable (this is also the order that maximizes caching, see section 5):

1. **System instructions**: role, task, constraints, tone, what the model must not do.
2. **Stable context**: business rules, glossary, category definitions.
3. **Examples** (few-shot): 2 to 5 representative cases, including at least one edge case and one "I don't know" case.
4. **Dynamic context**: retrieved documents (RAG), conversation history.
5. **User input**, delimited by tags.

**Management**

- One file per prompt (template, YAML or Markdown), with an identifier and a version (`ticket_triage@v3`).
- Variables injected by a template engine that escapes delimiters: user input must not be able to close a prompt tag.
- Every logged response carries the prompt and model version: without it, a regression cannot be explained.
- Pin the exact model version (not a "latest" alias): a model change is tested like a prompt change.
- Explicit parameters: low `temperature` (0 to 0.3) for extraction and classification, bounded `max_tokens`.

## 4. Checks: guardrails and evals

Checks happen at two moments: on every request (guardrails, online) and before every prompt or model change (evals, offline).

**Online guardrails, on every request**

| Step | Check | On failure |
| --- | --- | --- |
| Before the call | Input size, language, forbidden content, injection attempt detection, personal data masking | Explicit refusal to the user |
| After the call: format | Valid JSON, matches the schema, valid DTO | 1 retry, then fallback |
| After the call: business | Consistent values (amount within a range, ID exists in the database, known category) | Human escalation |
| After the call: content | No personal data or secret in the response, no toxic content | Response blocked, logged |
| Confidence | Low `confidence` or `needs_human` set to true | Human review queue |

**Offline evals, before every deployment**

- **Eval set** (*golden set*): 50 to 200 real, anonymized cases with the expected answer, including edge cases and past failures observed in production.
- **Scoring**: exact match when the output is structured (category, extracted field); *LLM-as-a-judge* with a written rubric for free text, calibrated on a hand-scored sample.
- **CI threshold**: the pipeline fails if the score drops below the threshold set during scoping, or below the version in production.
- **Unit tests**: the LLM client is mocked; parsing, validation, retries and fallbacks are tested deterministically. Evals, on the other hand, call the real model.
- **Security tests**: a suite of known injection prompts must be rejected or neutralized on every version.

## 5. Caching: three levels, three uses

Caching is the most cost-effective lever on cost and latency, provided it never serves a stale response or another user's.

| Level | What is reused | Key | When to use it | Pitfall |
| --- | --- | --- | --- | --- |
| Prompt caching (provider) | The stable prompt prefix already processed by the model | Handled by the API on an identical prefix | Long system prompt, examples, repeated documents | A single variable placed first (date, name) breaks the whole prefix |
| Exact response cache | The full response | Hash of (prompt version, model, parameters, normalized input) | Deterministic tasks on recurring inputs (classifying the same document) | Forgetting the prompt version in the key: the old response is served after a deployment |
| Semantic cache | The response to a similar question | Input embedding + similarity threshold | FAQ, frequently rephrased questions | False positives: two similar questions that need two different answers |

**Rules**

- Order the prompt from most stable to most variable (section 3) so that prompt caching applies.
- Include everything that changes the response in the key: prompt version, model, parameters, and the user's scope (tenant, permissions) as soon as the response depends on private data.
- Only cache responses that passed the guardrails.
- TTL aligned with source data freshness; event-based invalidation when the source changes (document edited → purge related entries, via cache tags).
- Measure the hit rate: a cache that is rarely hit is not worth its complexity.

## 6. Resilience, cost and latency

The model's API will go down, slow down and return 429 errors: the application must stay usable in all three cases.

**Resilience**

- **Explicit timeout** on every call, suited to the task (short when synchronous, long when asynchronous).
- **Retry** with exponential backoff and jitter, only on transient errors (429, 5xx, timeout), never on a 400.
- **Circuit breaker**: after N failures, stop calling for a while and switch to the fallback.
- **Fallback** defined per use case: secondary model, cached response, simple business rule, or explicit degradation ("suggestion unavailable").
- **Asynchronous** whenever the user isn't waiting for the response: message queue, with retries and a dead-letter queue.
- **Idempotency**: a replayed message must not create the same action twice.

**Cost**

- Estimate cost per request (input + output tokens × price) and multiply by expected volume before going to production.
- Caps: `max_tokens` per call, quota per user or tenant, monthly budget with an alert.
- Levers: prompt caching, smallest sufficient model, batch API for deferred processing, RAG context reduced to relevant passages.

**Latency**

- Stream the response for conversational uses: time to first token matters more than total time.
- Independent calls in parallel; precompute offline whatever can be (summaries, embeddings).

## 7. Security and compliance

Any text that enters the prompt (user input, document, web page, tool result) can carry instructions: security rests on what the model *can do*, not on what you ask it not to do.

- **Prompt injection**: delimit untrusted data, never give it the authority of system instructions, and above all limit the consequences. The model never decides an irreversible action on its own.
- **Least privilege on tools** (tool use, agents): each exposed tool checks the current user's permissions itself; the model is never a source of authorization.
- **Untrusted output**: the model's response is escaped before display (XSS), never concatenated into SQL, a shell command or a URL.
- **Personal data**: minimize what is sent, pseudonymize when possible, check the provider's contract (retention, use for training, hosting region), update the GDPR register and user notices.
- **Secrets**: API key in a secrets manager, one key per environment, scheduled rotation. Never in the prompt or in logs.
- **Logs**: logged prompts and responses contain user data; they get the same access and retention policy as the source data.
- **Regulatory framework**: determine whether the use case falls into a high-risk category of the EU AI Act, and tell users they are interacting with an AI where required (not verified here: to be checked with legal counsel for each use case).

## 8. Observability and progressive rollout

An AI degrades without a single 500 error: quality drops silently. So measure quality in production, not just availability, and expose every new version to a fraction of traffic first.

**Trace on every call**

- Prompt version, model, parameters, correlation ID of the business request.
- Input tokens, output tokens, tokens read from cache, computed cost.
- Total latency and time to first token.
- Guardrail outcome: schema valid or not, retry, fallback, human escalation.

**Dashboards and alerts**

- Error, retry and fallback rates; p95 latency; cost per day and per tenant.
- Quality signals: user feedback (thumbs up/down), rate of manual corrections, escalation rate.
- A production sample reviewed regularly; errors found there join the eval set.

**Rolling out a new version (prompt or model)**

Each version sits behind a *feature flag* that switches back to the previous one without redeploying code. Prerequisite: CI evals above the threshold.

```mermaid
flowchart LR
    P1["1. Shadow<br/>called in parallel,<br/>response not shown"] -- "quality ≥ prod<br/>on the same traffic" --> P2["2. Canary<br/>small share of traffic,<br/>compared with prod"]
    P2 -- "errors, latency, cost<br/>within thresholds" --> P3["3. Ramp-up<br/>traffic increased<br/>step by step"]
    P3 -- "user feedback<br/>stable" --> P4["4. General release<br/>100% of traffic,<br/>old version kept ready"]
    P4 -. "rollback: the flag switches back" .-> P1
```

A version gains traffic only by passing each gate; at any phase, the flag withdraws it without a redeploy.

## 9. Production checklist

**Scoping**

- [ ] Quantified success criteria (quality, p95 latency, cost per request)
- [ ] Decisions reserved for a human listed
- [ ] Exact model version pinned

**Data and prompt**

- [ ] Strict output JSON schema, deserialized and validated into a DTO
- [ ] "I don't know" case covered by the schema
- [ ] Prompt versioned in the repository, user input delimited and escaped

**Checks**

- [ ] Guardrails before and after the call in place
- [ ] Eval set and blocking threshold in CI
- [ ] Unit tests with a mocked LLM client (parsing, retry, fallback)
- [ ] Injection test suite

**Performance and cost**

- [ ] Prompt ordered for prompt caching; response cache key includes version, model and tenant
- [ ] Timeout, retry, circuit breaker, fallback tested by cutting the API
- [ ] Quotas and budget alert configured

**Security and operations**

- [ ] Tools exposed to the model bound to the user's permissions
- [ ] Output escaped before display
- [ ] API key in secrets, absent from logs
- [ ] GDPR register and provider contract checked
- [ ] Traces and dashboards in place, rollback feature flag tested
