import { beforeEach, describe, expect, it, onTestFinished } from "vitest";
import type { AcmeRequest, Proposal, ProposalInput } from "../src/apis.js";
import { AUTO_APPROVE } from "../src/autoapprove.js";
import type { Analysis, Path } from "../src/decide.js";
import { HttpError } from "../src/http.js";
import { type AcmePort, type Engine, runJob } from "../src/pipeline.js";

/** In-memory Acme with the sandbox's rules: one pending proposal per request, Idempotency-Key replay, add conflicts. */
class FakeAcme implements AcmePort {
  requestsById = new Map<string, AcmeRequest>();
  props: Proposal[] = [];
  keys = new Map<string, string>();
  catalog = new Set<string>();
  calls = { propose: 0, approve: 0, reject: 0 };
  failApproveOnce?: string;

  addRequest(id: string) {
    this.requestsById.set(id, {
      id,
      created_at: `2026-10-1${this.requestsById.size}T00:00:00Z`,
      channel: "app",
      client: { id: `cli_${id}`, first_name: "Léa" },
      message: "…",
      status: "open",
      pending_proposal_id: null,
    });
  }
  async requests(q: { status?: string } = {}) {
    return [...this.requestsById.values()].filter((r) => !q.status || r.status === q.status).map((r) => ({ ...r }));
  }
  async proposals(q: { status?: string; request_id?: string } = {}) {
    return this.props.filter((p) => (!q.status || p.status === q.status) && (!q.request_id || p.request_id === q.request_id)).map((p) => ({ ...p }));
  }
  async proposal(id: string) {
    return { ...(this.props.find((p) => p.id === id) as Proposal) };
  }
  async propose(requestId: string, input: ProposalInput, key: string) {
    this.calls.propose++;
    const replay = this.keys.get(key);
    if (replay) return this.proposal(replay);
    const req = this.requestsById.get(requestId) as AcmeRequest;
    if (req.status !== "open") throw new HttpError(409, "POST", "/proposals", { error: { code: "request_not_open" } });
    const p: Proposal = {
      ...input,
      id: `prop_${this.props.length + 1}`,
      request_id: requestId,
      status: "pending",
      created_at: "now",
      reviewed_at: null,
      review_note: null,
    };
    this.props.push(p);
    this.keys.set(key, p.id);
    req.status = "pending_review";
    req.pending_proposal_id = p.id;
    return { ...p };
  }
  private pending(id: string) {
    const p = this.props.find((x) => x.id === id) as Proposal;
    if (p.status !== "pending") throw new HttpError(409, "POST", "/approve", { error: { code: "proposal_not_pending" } });
    return p;
  }
  async approve(id: string, note: string) {
    this.calls.approve++;
    const p = this.pending(id);
    if (this.failApproveOnce === id) {
      this.failApproveOnce = undefined;
      throw new HttpError(500, "POST", "/approve", { error: { code: "boom" } });
    }
    if (p.decision === "add") {
      if (this.catalog.has(p.refdata_instrument_id as string)) throw new HttpError(409, "POST", "/approve", { error: { code: "already_in_catalog" } });
      this.catalog.add(p.refdata_instrument_id as string);
    }
    Object.assign(p, { status: "approved", review_note: note });
    Object.assign(this.requestsById.get(p.request_id) as AcmeRequest, { status: "resolved", pending_proposal_id: null });
    return {};
  }
  async reject(id: string, note: string) {
    this.calls.reject++;
    const p = this.pending(id);
    Object.assign(p, { status: "rejected", review_note: note });
    Object.assign(this.requestsById.get(p.request_id) as AcmeRequest, { status: "open", pending_proposal_id: null });
    return {};
  }
}

const analysis = (requestId: string, decision: Proposal["decision"], path: Path, extra: Partial<ProposalInput> = {}): Analysis => ({
  requestId,
  path,
  flags: [],
  proposal: { decision, rationale: "r", client_reply: "c", evidence: { path, flags: [] }, ...extra },
});

/** An engine whose answers are given per request (a plan entry can read the fake catalogue, like the real engine). */
const engineFor =
  (plan: Record<string, () => Analysis>): (() => Engine) =>
  () => ({ analyse: async (r) => (plan[r.id] as () => Analysis)() });

let f: FakeAcme;
beforeEach(() => {
  f = new FakeAcme();
});

describe("runJob", () => {
  it("in shadow mode, approves nothing and tells the person the job would have", async () => {
    f.addRequest("req_a");
    const s = await runJob({
      acme: f,
      autoApprove: true,
      shadow: true,
      makeEngine: engineFor({ req_a: () => analysis("req_a", "map", "isin", { catalog_instrument_id: "cat_1" }) }),
    });
    expect(s.autoApproved).toEqual([]);
    expect(s.forPerson).toEqual([{ proposal: "prop_1", why: expect.stringMatching(/^shadow: .*map via isin/) }]);
    expect(f.props[0]?.status).toBe("pending");
  });

  it("proposes once per open request, approves the listed paths and leaves the rest to a person", async () => {
    f.addRequest("req_a");
    f.addRequest("req_b");
    const s = await runJob({
      acme: f,
      autoApprove: true,
      makeEngine: engineFor({
        req_a: () => analysis("req_a", "map", "isin", { catalog_instrument_id: "cat_1" }),
        req_b: () => analysis("req_b", "add", "name", { refdata_instrument_id: "t_1" }),
      }),
    });
    expect(s.proposed).toHaveLength(2);
    expect(s.autoApproved).toEqual(["prop_1"]);
    expect(s.forPerson).toEqual([{ proposal: "prop_2", why: expect.stringMatching(/add via name/) }]);
    expect(f.props.find((p) => p.id === "prop_1")?.review_note).toMatch(/automatically/);
  });

  it("creates nothing the second time", async () => {
    f.addRequest("req_a");
    const deps = {
      acme: f,
      autoApprove: false,
      makeEngine: engineFor({ req_a: () => analysis("req_a", "add", "name", { refdata_instrument_id: "t_1" }) }),
    };
    await runJob(deps);
    const second = await runJob(deps);
    expect(second.proposed).toHaveLength(0);
    expect(f.props).toHaveLength(1);
  });

  it("does not approve anything when auto-approval is off (kill switch)", async () => {
    f.addRequest("req_a");
    const s = await runJob({
      acme: f,
      autoApprove: false,
      makeEngine: engineFor({ req_a: () => analysis("req_a", "map", "isin", { catalog_instrument_id: "cat_1" }) }),
    });
    expect(s.autoApproved).toEqual([]);
    expect(f.calls.approve).toBe(0);
  });

  it("turns an add that lost the race into a map, with what changed in the rationale", async () => {
    // Only an add approved on its own can lose the race: switch the pair on for this test, whatever its mode in the list.
    const rule = AUTO_APPROVE.find((r) => r.decision === "add" && r.path === "isin") as { mode: "on" | "shadow" };
    const mode = rule.mode;
    rule.mode = "on";
    onTestFinished(() => {
      rule.mode = mode;
    });
    f.addRequest("req_a");
    f.addRequest("req_b");
    const addOrMap = (id: string) => () =>
      f.catalog.has("t_x") ? analysis(id, "map", "isin", { catalog_instrument_id: "cat_x" }) : analysis(id, "add", "isin", { refdata_instrument_id: "t_x" });
    const s = await runJob({ acme: f, autoApprove: true, makeEngine: engineFor({ req_a: addOrMap("req_a"), req_b: addOrMap("req_b") }) });
    const b = f.props.filter((p) => p.request_id === "req_b");
    expect(b.map((p) => [p.decision, p.status])).toEqual([
      ["add", "rejected"],
      ["map", "approved"],
    ]);
    expect(b[1]?.rationale).toMatch(/Changed since prop_2 \(add\) was rejected/);
    expect(s.failed).toEqual([]);
  });

  it("never proposes again a decision a person rejected, but proposes a different one", async () => {
    f.addRequest("req_a");
    let decision: "map" | "reject" = "map";
    const deps = {
      acme: f,
      autoApprove: false,
      makeEngine: engineFor({
        req_a: () =>
          decision === "map"
            ? analysis("req_a", "map", "isin", { catalog_instrument_id: "cat_1" })
            : analysis("req_a", "reject", "isin", { reason_code: "liquidated" }),
      }),
    };
    await runJob(deps);
    await f.reject("prop_1", "wrong share class");
    const same = await runJob(deps);
    expect(same.proposed).toEqual([]);
    expect(same.skipped[0]?.why).toMatch(/already rejected/);

    decision = "reject";
    const changed = await runJob({ ...deps, autoApprove: true });
    expect(changed.proposed).toEqual(["prop_2"]);
    // A re-proposal after a person's rejection goes back to a person, even on an automatic path.
    expect(changed.forPerson[0]?.why).toMatch(/rejected an earlier proposal/);
  });

  it("keeps going when one request fails, and reports it", async () => {
    f.addRequest("req_a");
    f.addRequest("req_b");
    const s = await runJob({
      acme: f,
      autoApprove: false,
      makeEngine: engineFor({
        req_a: () => {
          throw new Error("model unavailable");
        },
        req_b: () => analysis("req_b", "map", "isin", { catalog_instrument_id: "cat_1" }),
      }),
    });
    expect(s.failed).toEqual([{ request: "req_a", error: "model unavailable" }]);
    expect(s.proposed).toEqual(["prop_1"]);
  });

  it("reports an approval that fails for another reason instead of crashing, and leaves the proposal pending", async () => {
    f.addRequest("req_a");
    f.failApproveOnce = "prop_1";
    const s = await runJob({
      acme: f,
      autoApprove: true,
      makeEngine: engineFor({ req_a: () => analysis("req_a", "map", "isin", { catalog_instrument_id: "cat_1" }) }),
    });
    expect(s.failed[0]?.error).toMatch(/approve prop_1: boom/);
    expect(f.props[0]?.status).toBe("pending");
  });
});
