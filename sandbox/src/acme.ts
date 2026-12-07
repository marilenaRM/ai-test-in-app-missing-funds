// Fake Acme: the operations side. Holds the queue of client requests, the catalogue of
// instruments available in the app, and proposals. Agents propose, reviewers approve.

import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { bearerToken, HttpError, paginate, type Context, type Json, type Route, type ServiceOptions } from "./http.ts";
import { nameScore } from "./search.ts";
import type { CatalogInstrument, ClientRequest, Dataset } from "./types.ts";
import { acmeConsoleRoutes } from "./ui/acme-pages.ts";

export type AcmeConfig = {
  agentToken: string;
  reviewerToken: string;
  logDir: string;
  openapiPath: string;
  // Where the RefData console is, for links from this console.
  refdataConsoleUrl: string;
};

const DECISIONS = ["add", "map", "reject", "ask_client", "duplicate"] as const;
type Decision = (typeof DECISIONS)[number];

const REASON_CODES: Partial<Record<Decision, readonly string[]>> = {
  reject: ["not_found", "liquidated", "unsupported_asset_type"],
  ask_client: ["invalid_isin", "ambiguous", "not_identified", "conflicting_information"],
};

export type RequestStatus = "open" | "pending_review" | "waiting_client" | "resolved";

export type HistoryEvent = { at: string; type: string; [key: string]: Json };

export type RequestState = ClientRequest & {
  status: RequestStatus;
  pending_proposal_id: string | null;
  resolution: { [key: string]: Json } | null;
  history: HistoryEvent[];
};

export type Proposal = {
  id: string;
  request_id: string;
  status: "pending" | "approved" | "rejected" | "withdrawn";
  decision: Decision;
  refdata_instrument_id: string | null;
  catalog_instrument_id: string | null;
  duplicate_of: string | null;
  reason_code: string | null;
  rationale: string;
  client_reply: string | null;
  confidence: number | null;
  evidence: Json;
  created_at: string;
  reviewed_at: string | null;
  review_note: string | null;
};

const MAX_LIMIT = 10;

function now(): string {
  return new Date().toISOString();
}

function asRecord(body: unknown): Record<string, unknown> {
  if (body === undefined) return {};
  if (typeof body !== "object" || body === null || Array.isArray(body)) {
    throw new HttpError(400, "invalid_body", "Request body must be a JSON object");
  }
  return body as Record<string, unknown>;
}

function optionalString(body: Record<string, unknown>, field: string, maxLength: number, errors: string[]): string | null {
  const value = body[field];
  if (value === undefined || value === null) return null;
  if (typeof value !== "string" || value.trim().length === 0) {
    errors.push(`${field} must be a non-empty string`);
    return null;
  }
  if (value.length > maxLength) errors.push(`${field} must be at most ${maxLength} characters`);
  return value;
}

export function acmeService(dataset: Dataset, config: AcmeConfig): ServiceOptions {
  const refdataById = new Map(dataset.instruments.map((instrument) => [instrument.id, instrument]));
  const catalog: CatalogInstrument[] = dataset.catalog.map((entry) => ({ ...entry }));
  const requests = new Map<string, RequestState>(
    [...dataset.requests]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((request) => [
        request.id,
        { ...request, status: "open", pending_proposal_id: null, resolution: null, history: [{ at: request.created_at, type: "received" }] },
      ]),
  );
  const proposals = new Map<string, Proposal>();
  const idempotency = new Map<string, { fingerprint: string; proposalId: string }>();
  let proposalCounter = 0;

  const requireRole = (ctx: Context, role: "agent" | "reviewer") => {
    if (ctx.caller !== role) {
      throw new HttpError(403, "forbidden", role === "reviewer" ? "Only a reviewer token can do this" : "Only an agent token can do this");
    }
  };

  const getRequest = (id: string): RequestState => {
    const request = requests.get(id);
    if (!request) throw new HttpError(404, "request_not_found", `No request with id ${id}`);
    return request;
  };

  const getProposal = (id: string): Proposal => {
    const proposal = proposals.get(id);
    if (!proposal) throw new HttpError(404, "proposal_not_found", `No proposal with id ${id}`);
    return proposal;
  };

  const getCatalogEntry = (id: string): CatalogInstrument | undefined => catalog.find((entry) => entry.id === id);

  const requestView = (request: RequestState) => ({ ...request }) as unknown as Json;
  const proposalView = (proposal: Proposal) => ({ ...proposal }) as unknown as Json;

  const parseProposal = (request: RequestState, body: Record<string, unknown>) => {
    const errors: string[] = [];
    const decision = body.decision;
    if (typeof decision !== "string" || !(DECISIONS as readonly string[]).includes(decision)) {
      throw new HttpError(422, "invalid_proposal", "Proposal is not valid", [`decision must be one of ${DECISIONS.join(", ")}`]);
    }
    const typedDecision = decision as Decision;
    const refdataInstrumentId = optionalString(body, "refdata_instrument_id", 100, errors);
    const catalogInstrumentId = optionalString(body, "catalog_instrument_id", 100, errors);
    const duplicateOf = optionalString(body, "duplicate_of", 100, errors);
    const reasonCode = optionalString(body, "reason_code", 100, errors);
    const rationale = optionalString(body, "rationale", 2000, errors);
    const clientReply = optionalString(body, "client_reply", 2000, errors);

    let confidence: number | null = null;
    if (body.confidence !== undefined && body.confidence !== null) {
      if (typeof body.confidence !== "number" || body.confidence < 0 || body.confidence > 1) errors.push("confidence must be a number between 0 and 1");
      else confidence = body.confidence;
    }
    const evidence = (body.evidence ?? null) as Json;
    if (evidence !== null && (typeof evidence !== "object" || Array.isArray(evidence))) errors.push("evidence must be a JSON object");
    if (JSON.stringify(evidence).length > 10_000) errors.push("evidence must be at most 10 KB once serialized");

    if (rationale === null) errors.push("rationale is required");
    if (typedDecision !== "duplicate" && clientReply === null) errors.push(`client_reply is required for decision ${typedDecision}`);
    if (typedDecision === "add" && refdataInstrumentId === null) errors.push("refdata_instrument_id is required for decision add");
    if (typedDecision === "map") {
      if (catalogInstrumentId === null) errors.push("catalog_instrument_id is required for decision map");
      else if (!getCatalogEntry(catalogInstrumentId)) errors.push(`catalog_instrument_id ${catalogInstrumentId} is not in the catalogue`);
    }
    if (typedDecision === "duplicate") {
      if (duplicateOf === null) errors.push("duplicate_of is required for decision duplicate");
      else if (duplicateOf === request.id) errors.push("duplicate_of cannot be the request itself");
      else if (!requests.has(duplicateOf)) errors.push(`duplicate_of ${duplicateOf} is not a known request`);
    }
    const allowedReasons = REASON_CODES[typedDecision];
    if (allowedReasons) {
      if (reasonCode === null) errors.push(`reason_code is required for decision ${typedDecision}: one of ${allowedReasons.join(", ")}`);
      else if (!allowedReasons.includes(reasonCode)) errors.push(`reason_code for decision ${typedDecision} must be one of ${allowedReasons.join(", ")}`);
    }

    if (errors.length > 0) throw new HttpError(422, "invalid_proposal", "Proposal is not valid", errors);
    return {
      decision: typedDecision,
      refdata_instrument_id: typedDecision === "add" ? refdataInstrumentId : null,
      catalog_instrument_id: typedDecision === "map" ? catalogInstrumentId : null,
      duplicate_of: typedDecision === "duplicate" ? duplicateOf : null,
      reason_code: allowedReasons ? reasonCode : null,
      rationale: rationale as string,
      client_reply: clientReply,
      confidence,
      evidence,
    };
  };

  const execute = (proposal: Proposal, request: RequestState): { [key: string]: Json } => {
    switch (proposal.decision) {
      case "add": {
        const instrument = refdataById.get(proposal.refdata_instrument_id as string);
        if (!instrument) {
          throw new HttpError(422, "unknown_refdata_instrument", `RefData has no instrument ${proposal.refdata_instrument_id}. Reject this proposal.`);
        }
        const existing = catalog.find((entry) => entry.isin === instrument.isin);
        if (existing) {
          throw new HttpError(409, "already_in_catalog", `${instrument.isin} is already in the catalogue as ${existing.id}. Reject this proposal.`, {
            catalog_instrument_id: existing.id,
          });
        }
        const entry: CatalogInstrument = {
          id: `cat_${randomBytes(3).toString("hex")}`,
          isin: instrument.isin,
          name: instrument.name,
          refdata_instrument_id: instrument.id,
          added_at: now(),
        };
        catalog.push(entry);
        return { type: "added", catalog_instrument_id: entry.id };
      }
      case "map":
        return { type: "mapped", catalog_instrument_id: proposal.catalog_instrument_id };
      case "reject":
        return { type: "rejected", reason_code: proposal.reason_code };
      case "ask_client":
        return { type: "asked_client", reason_code: proposal.reason_code };
      case "duplicate":
        if (proposal.duplicate_of === request.id) throw new HttpError(422, "invalid_duplicate", "A request cannot duplicate itself");
        return { type: "duplicate", duplicate_of: proposal.duplicate_of };
    }
  };

  const routes: Route[] = [
    { method: "GET", pattern: "/health", handler: () => ({ status: 200, body: { status: "ok" } }) },
    {
      method: "GET",
      pattern: "/openapi.yaml",
      handler: () => ({ status: 200, text: readFileSync(config.openapiPath, "utf8"), headers: { "content-type": "application/yaml" } }),
    },
    {
      method: "GET",
      pattern: "/v1/requests",
      handler: (ctx) => {
        const status = ctx.query.get("status");
        const statuses: RequestStatus[] = ["open", "pending_review", "waiting_client", "resolved"];
        if (status !== null && !(statuses as string[]).includes(status)) {
          throw new HttpError(400, "invalid_status", `status must be one of ${statuses.join(", ")}`);
        }
        const clientId = ctx.query.get("client_id");
        const items = [...requests.values()].filter(
          (request) => (status === null || request.status === status) && (clientId === null || request.client.id === clientId),
        );
        const page = paginate(items, ctx.query, MAX_LIMIT);
        return { status: 200, body: { data: page.data.map(requestView), next_cursor: page.next_cursor } };
      },
    },
    { method: "GET", pattern: "/v1/requests/:id", handler: (ctx) => ({ status: 200, body: requestView(getRequest(ctx.params.id)) }) },
    {
      method: "POST",
      pattern: "/v1/requests/:id/proposals",
      handler: (ctx) => {
        requireRole(ctx, "agent");
        const request = getRequest(ctx.params.id);
        const key = ctx.headers["idempotency-key"];
        if (typeof key !== "string" || key.trim().length === 0) {
          throw new HttpError(400, "missing_idempotency_key", "Send a unique Idempotency-Key header with every proposal");
        }
        const fingerprint = JSON.stringify({ path: ctx.path, body: ctx.body ?? null });
        const previous = idempotency.get(key);
        if (previous) {
          if (previous.fingerprint !== fingerprint) {
            throw new HttpError(422, "idempotency_key_reused", "This Idempotency-Key was already used with a different request");
          }
          return { status: 200, body: proposalView(getProposal(previous.proposalId)), headers: { "idempotent-replayed": "true" } };
        }
        if (request.status !== "open") {
          throw new HttpError(409, "request_not_open", `Request ${request.id} is ${request.status}`, {
            status: request.status,
            pending_proposal_id: request.pending_proposal_id,
          });
        }
        const parsed = parseProposal(request, asRecord(ctx.body));
        proposalCounter += 1;
        const proposal: Proposal = {
          id: `prop_${String(proposalCounter).padStart(4, "0")}`,
          request_id: request.id,
          status: "pending",
          ...parsed,
          created_at: now(),
          reviewed_at: null,
          review_note: null,
        };
        proposals.set(proposal.id, proposal);
        idempotency.set(key, { fingerprint, proposalId: proposal.id });
        request.status = "pending_review";
        request.pending_proposal_id = proposal.id;
        request.history.push({ at: proposal.created_at, type: "proposal_created", proposal_id: proposal.id, decision: proposal.decision });
        return { status: 201, body: proposalView(proposal) };
      },
    },
    {
      method: "GET",
      pattern: "/v1/proposals",
      handler: (ctx) => {
        const status = ctx.query.get("status");
        const requestId = ctx.query.get("request_id");
        const items = [...proposals.values()].filter(
          (proposal) => (status === null || proposal.status === status) && (requestId === null || proposal.request_id === requestId),
        );
        const page = paginate(items, ctx.query, MAX_LIMIT);
        return { status: 200, body: { data: page.data.map(proposalView), next_cursor: page.next_cursor } };
      },
    },
    { method: "GET", pattern: "/v1/proposals/:id", handler: (ctx) => ({ status: 200, body: proposalView(getProposal(ctx.params.id)) }) },
    {
      method: "POST",
      pattern: "/v1/proposals/:id/withdraw",
      handler: (ctx) => {
        requireRole(ctx, "agent");
        const proposal = getProposal(ctx.params.id);
        if (proposal.status !== "pending") throw new HttpError(409, "proposal_not_pending", `Proposal ${proposal.id} is ${proposal.status}`);
        const request = getRequest(proposal.request_id);
        proposal.status = "withdrawn";
        request.status = "open";
        request.pending_proposal_id = null;
        request.history.push({ at: now(), type: "proposal_withdrawn", proposal_id: proposal.id });
        return { status: 200, body: proposalView(proposal) };
      },
    },
    {
      method: "POST",
      pattern: "/v1/proposals/:id/approve",
      handler: (ctx) => {
        requireRole(ctx, "reviewer");
        const proposal = getProposal(ctx.params.id);
        if (proposal.status !== "pending") throw new HttpError(409, "proposal_not_pending", `Proposal ${proposal.id} is ${proposal.status}`);
        const note = optionalString(asRecord(ctx.body), "note", 2000, []);
        const request = getRequest(proposal.request_id);
        const resolution = execute(proposal, request);
        const at = now();
        proposal.status = "approved";
        proposal.reviewed_at = at;
        proposal.review_note = note;
        request.status = proposal.decision === "ask_client" ? "waiting_client" : "resolved";
        request.pending_proposal_id = null;
        request.resolution = resolution;
        request.history.push({ at, type: "proposal_approved", proposal_id: proposal.id });
        if (proposal.client_reply) request.history.push({ at, type: "reply_sent", message: proposal.client_reply });
        return { status: 200, body: { proposal: proposalView(proposal), request: requestView(request) } };
      },
    },
    {
      method: "POST",
      pattern: "/v1/proposals/:id/reject",
      handler: (ctx) => {
        requireRole(ctx, "reviewer");
        const proposal = getProposal(ctx.params.id);
        if (proposal.status !== "pending") throw new HttpError(409, "proposal_not_pending", `Proposal ${proposal.id} is ${proposal.status}`);
        const note = optionalString(asRecord(ctx.body), "note", 2000, []);
        const request = getRequest(proposal.request_id);
        const at = now();
        proposal.status = "rejected";
        proposal.reviewed_at = at;
        proposal.review_note = note;
        request.status = "open";
        request.pending_proposal_id = null;
        request.history.push({ at, type: "proposal_rejected", proposal_id: proposal.id, note });
        return { status: 200, body: { proposal: proposalView(proposal), request: requestView(request) } };
      },
    },
    {
      method: "GET",
      pattern: "/v1/catalog/instruments",
      handler: (ctx) => {
        const isin = ctx.query.get("isin");
        const q = ctx.query.get("q");
        let items: Array<CatalogInstrument & { score?: number }> = catalog;
        if (isin !== null) items = items.filter((entry) => entry.isin === isin);
        if (q !== null) {
          items = items
            .map((entry) => ({ ...entry, score: nameScore(q, entry.name) }))
            .filter((entry) => entry.score >= 0.3)
            .sort((a, b) => (b.score ?? 0) - (a.score ?? 0));
        }
        const page = paginate(items, ctx.query, MAX_LIMIT);
        return { status: 200, body: { data: page.data as unknown as Json[], next_cursor: page.next_cursor } };
      },
    },
    {
      method: "GET",
      pattern: "/v1/catalog/instruments/:id",
      handler: (ctx) => {
        const entry = getCatalogEntry(ctx.params.id);
        if (!entry) throw new HttpError(404, "catalog_instrument_not_found", `No catalogue instrument with id ${ctx.params.id}`);
        return { status: 200, body: entry as unknown as Json };
      },
    },
  ];

  routes.push(
    ...acmeConsoleRoutes({
      requests,
      proposals,
      catalog,
      initialCatalogIds: new Set(dataset.catalog.map((entry) => entry.id)),
      refdataById,
      refdataConsoleUrl: config.refdataConsoleUrl,
    }),
  );

  return {
    name: "acme",
    routes,
    logDir: config.logDir,
    authenticate: (ctx: Context) => {
      const token = bearerToken(ctx);
      if (token === null) throw new HttpError(401, "missing_token", "Send a token in the Authorization: Bearer header");
      if (token === config.agentToken) ctx.caller = "agent";
      else if (token === config.reviewerToken) ctx.caller = "reviewer";
      else throw new HttpError(401, "invalid_token", "Token is not valid");
    },
  };
}
