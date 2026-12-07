/**
 * The job's logic, separated from its entry point (job.ts) so it can be tested against an in-memory Acme.
 */
import { createHash } from "node:crypto";
import type { Acme, AcmeRequest, Proposal, ProposalInput } from "./apis.js";
import { AUTO_APPROVE_PREFIX, AUTO_REJECT_PREFIX, needsPerson } from "./autoapprove.js";
import type { Analysis } from "./decide.js";
import { HttpError } from "./http.js";
import { log } from "./log.js";

export type AcmePort = Pick<Acme, "requests" | "proposals" | "proposal" | "propose" | "approve" | "reject">;
export interface Engine {
  analyse(req: AcmeRequest): Promise<Analysis>;
}
export interface JobDeps {
  acme: AcmePort;
  /** Called once per pass: the catalogue may have changed after an approval. */
  makeEngine: () => Engine;
  autoApprove: boolean;
  /** Shadow mode (ADR 0013): approve nothing, tell the person what the job would have approved. */
  shadow?: boolean;
}

const same = (a: Pick<Proposal, "decision" | "refdata_instrument_id" | "catalog_instrument_id" | "duplicate_of" | "reason_code">, b: ProposalInput) =>
  a.decision === b.decision &&
  (a.refdata_instrument_id ?? null) === (b.refdata_instrument_id ?? null) &&
  (a.catalog_instrument_id ?? null) === (b.catalog_instrument_id ?? null) &&
  (a.duplicate_of ?? null) === (b.duplicate_of ?? null) &&
  (a.reason_code ?? null) === (b.reason_code ?? null);

export const idempotencyKey = (requestId: string, body: ProposalInput) =>
  `missing-fund:${requestId}:${createHash("sha256").update(JSON.stringify(body)).digest("hex").slice(0, 24)}`;

export interface Summary {
  proposed: string[];
  skipped: { request: string; why: string }[];
  failed: { request: string; error: string }[];
  autoApproved: string[];
  forPerson: { proposal: string; why: string }[];
}

async function proposeAll(d: JobDeps, summary: Summary) {
  const { acme } = d;
  // A fresh engine each pass: the catalogue may have changed after an approval.
  const engine = d.makeEngine();
  const open = await acme.requests({ status: "open" });
  for (const req of open) {
    try {
      await proposeOne(acme, engine, req, summary);
    } catch (e) {
      // One bad request must not stop the queue: it stays open and is retried at the next run.
      const error = e instanceof HttpError ? `${e.status} ${JSON.stringify(e.body)}` : e instanceof Error ? e.message : String(e);
      summary.failed.push({ request: req.id, error });
      log("propose_failed", { request: req.id, error });
    }
  }
}

async function proposeOne(acme: AcmePort, engine: Engine, req: AcmeRequest, summary: Summary) {
  if (req.pending_proposal_id) return;
  const analysis = await engine.analyse(req);
  const body = analysis.proposal;

  // After a rejection the request is open again: never propose what a reviewer already rejected.
  const previous = (await acme.proposals({ request_id: req.id })).filter((p) => p.status === "rejected" || p.status === "withdrawn");
  const rejected = previous.filter((p) => p.status === "rejected");
  // Only a person's rejection blocks the same decision; the job's own conflict rejections do not.
  if (rejected.some((p) => same(p, body) && !p.review_note?.startsWith(AUTO_REJECT_PREFIX))) {
    summary.skipped.push({ request: req.id, why: `a reviewer already rejected "${body.decision}", nothing changed: left to a person` });
    log("skip_rejected_before", { request: req.id, decision: body.decision });
    return;
  }
  if (rejected.length) {
    const last = rejected[rejected.length - 1] as Proposal;
    body.rationale =
      `${body.rationale} Changed since ${last.id} (${last.decision}) was rejected${last.review_note ? ` with "${last.review_note}"` : ""}: now ${body.decision}.`.slice(
        0,
        2000,
      );
    body.evidence.previous_rejections = rejected.map((p) => ({ id: p.id, decision: p.decision, note: p.review_note ?? null }));
  }

  try {
    const created = await acme.propose(req.id, body, idempotencyKey(req.id, body));
    summary.proposed.push(created.id);
    log("proposed", { request: req.id, proposal: created.id, decision: body.decision, path: analysis.path });
  } catch (e) {
    // 409: someone (another run, a person) proposed in the meantime. Not an error for us.
    if (e instanceof HttpError && e.status === 409) {
      summary.skipped.push({ request: req.id, why: "no longer open (proposed in the meantime)" });
      return;
    }
    throw e;
  }
}

/** Returns true when an approval reopened a request (an add that became a map): the caller proposes again. */
async function approveAll(acme: AcmePort, shadow: boolean, summary: Summary): Promise<boolean> {
  let reopened = false;
  for (const p of await acme.proposals({ status: "pending" })) {
    const why = needsPerson(p, shadow);
    if (why) {
      if (!summary.forPerson.some((f) => f.proposal === p.id)) summary.forPerson.push({ proposal: p.id, why });
      continue;
    }
    const path = (p.evidence as { path?: string } | null)?.path;
    try {
      await acme.approve(p.id, `${AUTO_APPROVE_PREFIX} by the missing-fund job: ${p.decision} via ${path} is on the auto-approval list (see README).`);
      summary.autoApproved.push(p.id);
      log("auto_approved", { proposal: p.id, request: p.request_id, decision: p.decision, path });
    } catch (e) {
      const code = e instanceof HttpError ? ((e.body as { error?: { code?: string } })?.error?.code ?? String(e.status)) : "network";
      try {
        if (code === "already_in_catalog") {
          // An add whose fund another request added in the meantime: reject it, the request reopens,
          // and the next pass proposes a map (the policy's own example).
          await acme.reject(p.id, `${AUTO_REJECT_PREFIX}: the approval failed with ${code}. The job proposes again with the current catalogue.`);
          log("auto_rejected_on_conflict", { proposal: p.id, request: p.request_id, code });
          reopened = true;
        } else if ((await acme.proposal(p.id)).review_note?.startsWith(AUTO_APPROVE_PREFIX)) {
          // A retried approve whose first attempt went through (timeout): it is done. A person's approval is not counted.
          summary.autoApproved.push(p.id);
        } else {
          // Anything else (a person acted meanwhile, unknown_refdata_instrument...): leave it, report it.
          summary.failed.push({ request: p.request_id, error: `approve ${p.id}: ${code}` });
          log("auto_approve_failed", { proposal: p.id, request: p.request_id, code });
        }
      } catch (inner) {
        summary.failed.push({ request: p.request_id, error: `approve ${p.id}: ${code}, then ${inner instanceof Error ? inner.message : inner}` });
      }
    }
  }
  return reopened;
}

export async function runJob(d: JobDeps): Promise<Summary> {
  const summary: Summary = { proposed: [], skipped: [], failed: [], autoApproved: [], forPerson: [] };
  log("job_started", { autoApprove: d.autoApprove, shadow: d.shadow ?? false });
  await proposeAll(d, summary);
  if (d.autoApprove) {
    // Requests reopened by a conflict are proposed again, then approved: two extra passes at most.
    let reopened = await approveAll(d.acme, d.shadow ?? false, summary);
    for (let pass = 0; reopened && pass < 2; pass++) {
      await proposeAll(d, summary);
      reopened = await approveAll(d.acme, d.shadow ?? false, summary);
    }
  }
  log("job_finished", {
    proposed: summary.proposed.length,
    auto_approved: summary.autoApproved.length,
    for_person: summary.forPerson.length,
    failed: summary.failed.length,
  });
  return summary;
}
