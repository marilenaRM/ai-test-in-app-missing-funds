import { describe, expect, it } from "vitest";
import { ProposalInputSchema } from "../src/apis.js";

const ok = { decision: "map", catalog_instrument_id: "cat_1", rationale: "r", client_reply: "c", evidence: {} } as const;
const issues = (p: unknown) => {
  const r = ProposalInputSchema.safeParse(p);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};

describe("proposal output contract", () => {
  it("accepts a well-formed proposal", () => {
    expect(issues(ok)).toEqual([]);
  });
  it("requires the field each decision needs", () => {
    expect(issues({ ...ok, catalog_instrument_id: undefined })).toEqual(["catalog_instrument_id: required for map"]);
    expect(issues({ ...ok, decision: "add" })).toContain("refdata_instrument_id: required for add");
  });
  it("only accepts the policy's reason codes", () => {
    expect(issues({ ...ok, decision: "reject", reason_code: "too_risky" })).toContain(
      "reason_code: must be one of not_found, liquidated, unsupported_asset_type",
    );
  });
  it("needs a reply, except for a duplicate which must have none", () => {
    expect(issues({ ...ok, client_reply: undefined })).toEqual(["client_reply: required"]);
    expect(issues({ decision: "duplicate", duplicate_of: "req_1", rationale: "r", client_reply: "c", evidence: {} })).toEqual([
      "client_reply: no reply for a duplicate",
    ]);
  });
  it("keeps evidence under Acme's 10 KB limit and texts under 2000 characters", () => {
    expect(issues({ ...ok, evidence: { big: "x".repeat(10_001) } })).toEqual(["evidence: over 10 KB"]);
    expect(issues({ ...ok, rationale: "x".repeat(2001) })).toHaveLength(1);
  });
});
