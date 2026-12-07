import { z } from "zod";
import type { Config } from "./config.js";
import { HttpClient, parseResponse } from "./http.js";
import { log } from "./log.js";

// ---------- Schemas: only the fields the job relies on, validated at the boundary ----------

export const RequestSchema = z.object({
  id: z.string(),
  created_at: z.string(),
  channel: z.string(),
  client: z.object({ id: z.string(), first_name: z.string() }),
  message: z.string(),
  status: z.enum(["open", "pending_review", "waiting_client", "resolved"]),
  pending_proposal_id: z.string().nullable(),
});
export type AcmeRequest = z.infer<typeof RequestSchema>;

export const ProposalSchema = z.object({
  id: z.string(),
  request_id: z.string(),
  status: z.enum(["pending", "approved", "rejected", "withdrawn"]),
  decision: z.enum(["add", "map", "reject", "ask_client", "duplicate"]),
  refdata_instrument_id: z.string().nullish(),
  catalog_instrument_id: z.string().nullish(),
  duplicate_of: z.string().nullish(),
  reason_code: z.string().nullish(),
  rationale: z.string(),
  client_reply: z.string().nullish(),
  confidence: z.number().nullish(),
  evidence: z.record(z.string(), z.unknown()).nullish(),
  created_at: z.string(),
  reviewed_at: z.string().nullish(),
  review_note: z.string().nullish(),
});
export type Proposal = z.infer<typeof ProposalSchema>;

export const CatalogSchema = z.object({ id: z.string(), isin: z.string(), name: z.string(), refdata_instrument_id: z.string() });
export type CatalogInstrument = z.infer<typeof CatalogSchema>;

const AssetType = z.enum(["fund", "etf", "structured_product", "private_equity"]);
export const InstrumentSchema = z.object({
  id: z.string(),
  isin: z.string(),
  name: z.string(),
  share_class: z.string().nullable(),
  fund_family_id: z.string().nullable(),
  management_company: z.string().nullish(),
  asset_type: AssetType,
  currency: z.string().nullish(),
  distribution: z.string().nullish(),
  status: z.enum(["active", "liquidated"]),
  liquidation_date: z.string().nullish(),
});
export type Instrument = z.infer<typeof InstrumentSchema>;

export const SummarySchema = z.object({
  id: z.string(),
  isin: z.string(),
  name: z.string(),
  share_class: z.string().nullable(),
  asset_type: AssetType,
  status: z.enum(["active", "liquidated"]),
  score: z.number().optional(),
});
export type InstrumentSummary = z.infer<typeof SummarySchema>;

const page = <T extends z.ZodType>(item: T) => z.object({ data: z.array(item), next_cursor: z.string().nullable().optional() });

/**
 * Output contract (ADR 0003): what the job sends is checked against Acme's rules before it leaves,
 * so a malformed proposal fails here with a readable message instead of a 400, or worse, a wrong one accepted.
 */
const REQUIRED: Record<string, "refdata_instrument_id" | "catalog_instrument_id" | "duplicate_of" | "reason_code"> = {
  add: "refdata_instrument_id",
  map: "catalog_instrument_id",
  duplicate: "duplicate_of",
  reject: "reason_code",
  ask_client: "reason_code",
};
const REASONS: Record<string, string[]> = {
  reject: ["not_found", "liquidated", "unsupported_asset_type"],
  ask_client: ["invalid_isin", "conflicting_information", "ambiguous", "not_identified"],
};
export const ProposalInputSchema = z
  .object({
    decision: z.enum(["add", "map", "reject", "ask_client", "duplicate"]),
    refdata_instrument_id: z.string().optional(),
    catalog_instrument_id: z.string().optional(),
    duplicate_of: z.string().optional(),
    reason_code: z.string().optional(),
    rationale: z.string().min(1).max(2000),
    client_reply: z.string().min(1).max(2000).optional(),
    evidence: z.record(z.string(), z.unknown()),
  })
  .superRefine((p, ctx) => {
    const field = REQUIRED[p.decision] as keyof typeof p;
    if (!p[field]) ctx.addIssue({ code: "custom", path: [field], message: `required for ${p.decision}` });
    const reasons = REASONS[p.decision];
    if (reasons && !reasons.includes(p.reason_code ?? ""))
      ctx.addIssue({ code: "custom", path: ["reason_code"], message: `must be one of ${reasons.join(", ")}` });
    if (p.decision === "duplicate" ? p.client_reply : !p.client_reply) {
      ctx.addIssue({ code: "custom", path: ["client_reply"], message: p.decision === "duplicate" ? "no reply for a duplicate" : "required" });
    }
    if (Buffer.byteLength(JSON.stringify(p.evidence)) > 10_000) ctx.addIssue({ code: "custom", path: ["evidence"], message: "over 10 KB" });
  });
export type ProposalInput = z.infer<typeof ProposalInputSchema>;

const onAttempt = (service: string) => (i: { method: string; url: string; attempt: number; status?: number; error?: string; ms: number }) => {
  if (i.attempt > 0 || (i.status ?? 0) >= 400 || i.error) log("http", { service, ...i });
};

// ---------- Acme ----------

export class Acme {
  private readonly agent: HttpClient;
  private readonly reviewer: HttpClient;

  constructor(cfg: Config) {
    const base = { baseUrl: cfg.ACME_URL, maxRetries: 5 };
    this.agent = new HttpClient({ ...base, headers: { authorization: `Bearer ${cfg.ACME_AGENT_TOKEN}` }, onAttempt: onAttempt("acme") });
    this.reviewer = new HttpClient({ ...base, headers: { authorization: `Bearer ${cfg.ACME_REVIEWER_TOKEN}` }, onAttempt: onAttempt("acme") });
  }

  private async all<T extends z.ZodType>(path: string, item: T, query: Record<string, string> = {}): Promise<z.infer<T>[]> {
    const out: z.infer<T>[] = [];
    let cursor: string | undefined;
    for (let i = 0; i < 1000; i++) {
      const p = parseResponse(page(item), await this.agent.get(path, { query: { ...query, limit: 10, cursor } }), path);
      out.push(...p.data);
      if (!p.next_cursor) return out;
      cursor = p.next_cursor;
    }
    throw new Error(`Pagination did not end on ${path}`);
  }

  requests(query: { status?: string; client_id?: string } = {}) {
    return this.all("/v1/requests", RequestSchema, query as Record<string, string>);
  }
  async request(id: string) {
    return parseResponse(RequestSchema, await this.agent.get(`/v1/requests/${id}`), "request");
  }
  proposals(query: { status?: string; request_id?: string } = {}) {
    return this.all("/v1/proposals", ProposalSchema, query as Record<string, string>);
  }
  async proposal(id: string) {
    return parseResponse(ProposalSchema, await this.agent.get(`/v1/proposals/${id}`), "proposal");
  }
  async catalogByIsin(isin: string): Promise<CatalogInstrument | undefined> {
    return (await this.all("/v1/catalog/instruments", CatalogSchema, { isin }))[0];
  }
  async propose(requestId: string, input: ProposalInput, idempotencyKey: string) {
    const checked = ProposalInputSchema.safeParse(input);
    if (!checked.success)
      throw new Error(
        `Proposal for ${requestId} breaks the output contract: ${checked.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")}`,
      );
    return parseResponse(ProposalSchema, await this.agent.post(`/v1/requests/${requestId}/proposals`, { body: input, idempotencyKey }), "proposal");
  }
  async approve(proposalId: string, note: string) {
    return this.reviewer.post(`/v1/proposals/${proposalId}/approve`, { body: { note } });
  }
  async reject(proposalId: string, note: string) {
    return this.reviewer.post(`/v1/proposals/${proposalId}/reject`, { body: { note } });
  }
}

// ---------- RefData (rate limited: 3 req/s, bursts of 5) ----------

export class RefData {
  private readonly http: HttpClient;
  private next = 0;
  private readonly cache = new Map<string, Promise<unknown>>();

  constructor(cfg: Config) {
    // 6 retries with Retry-After: RefData fails with 500 at random and 429s over the limit.
    this.http = new HttpClient({ baseUrl: cfg.REFDATA_URL, maxRetries: 6, headers: { "x-api-key": cfg.REFDATA_API_KEY }, onAttempt: onAttempt("refdata") });
  }

  /** Client-side pacing under the limit, so 429s stay the exception rather than the norm. */
  private async throttle() {
    const now = Date.now();
    const at = Math.max(now, this.next);
    this.next = at + 350;
    if (at > now) await new Promise((r) => setTimeout(r, at - now));
  }

  /** Reference data does not change during a run: each call is made once. */
  private cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
    let p = this.cache.get(key) as Promise<T> | undefined;
    if (!p) {
      p = (async () => {
        await this.throttle();
        return fn();
      })();
      p.catch(() => this.cache.delete(key));
      this.cache.set(key, p);
    }
    return p;
  }

  byIsin(isin: string): Promise<Instrument | undefined> {
    return this.cached(
      `isin:${isin}`,
      async () => parseResponse(page(InstrumentSchema), await this.http.get("/v1/instruments", { query: { isin } }), "instrument").data[0],
    );
  }
  search(q: string): Promise<InstrumentSummary[]> {
    return this.cached(
      `q:${q.toLowerCase()}`,
      async () => parseResponse(page(SummarySchema), await this.http.get("/v1/instruments/search", { query: { q, limit: 10 } }), "search").data,
    );
  }
  instrument(id: string): Promise<Instrument> {
    return this.cached(`id:${id}`, async () => parseResponse(InstrumentSchema, await this.http.get(`/v1/instruments/${id}`), "instrument"));
  }
  shareClasses(familyId: string): Promise<InstrumentSummary[]> {
    return this.cached(
      `fam:${familyId}`,
      async () => parseResponse(page(SummarySchema), await this.http.get(`/v1/fund-families/${familyId}/share-classes`), "share classes").data,
    );
  }
}
