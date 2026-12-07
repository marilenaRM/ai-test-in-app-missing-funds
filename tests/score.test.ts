import { describe, expect, it } from "vitest";
import { compareRuns, type Label, score } from "../evals/score.js";
import type { Analysis } from "../src/decide.js";

const label = (request_id: string, decision: string, field: Partial<Label> = {}): Label => ({
  request_id,
  decision,
  refdata_instrument_id: null,
  catalog_instrument_id: null,
  duplicate_of: null,
  reason_code: null,
  ...field,
});
const got = (decision: Analysis["proposal"]["decision"], extra: Partial<Analysis["proposal"]> = {}, path = "isin"): Analysis =>
  ({ requestId: "", path, flags: [], proposal: { decision, rationale: "", evidence: {}, ...extra } }) as Analysis;

describe("score", () => {
  it("ranks mistakes by what they cost, worst first", () => {
    const labels = new Map([
      ["r1", label("r1", "ask_client", { reason_code: "ambiguous" })],
      ["r2", label("r2", "add", { refdata_instrument_id: "t_1" })],
      ["r3", label("r3", "map", { catalog_instrument_id: "cat_1" })],
    ]);
    const r = score(
      [
        { request_id: "r1", analysis: got("add", { refdata_instrument_id: "t_9" }) }, // decided where it had to ask: a wrong add
        { request_id: "r2", analysis: got("ask_client", { reason_code: "ambiguous" }) }, // unneeded ask
        { request_id: "r3", analysis: got("map", { catalog_instrument_id: "cat_2" }) }, // wrong share class
      ],
      labels,
    );
    expect(r.mistakes.map((m) => m.kind)).toEqual(["wrong_add", "wrong_map", "unneeded_ask"]);
    expect(r.cost).toBe(10 + 8 + 3);
  });

  it("counts a crash as costly as the worst mistake", () => {
    const r = score([{ request_id: "r1", error: "boom" }], new Map([["r1", label("r1", "map")]]));
    expect(r.mistakes[0]?.kind).toBe("error");
    expect(r.cost).toBe(10);
  });

  it("checks the field, not only the decision, and keeps unlabelled requests apart", () => {
    const r = score(
      [
        { request_id: "r1", analysis: got("reject", { reason_code: "liquidated" }) },
        { request_id: "x", analysis: got("map", { catalog_instrument_id: "cat_1" }) },
      ],
      new Map([["r1", label("r1", "reject", { reason_code: "unsupported_asset_type" })]]),
    );
    expect(r.correct).toBe(0);
    expect(r.mistakes[0]?.kind).toBe("wrong_reason");
    expect(r.unlabelled).toEqual([{ request_id: "x", got: "map cat_1", path: "isin" }]);
  });

  it("breaks accuracy down by (decision, path)", () => {
    const r = score(
      [{ request_id: "r1", analysis: got("map", { catalog_instrument_id: "cat_1" }) }],
      new Map([["r1", label("r1", "map", { catalog_instrument_id: "cat_1" })]]),
    );
    expect(r.cells).toEqual([{ decision: "map", path: "isin", n: 1, correct: 1 }]);
  });
});

describe("compareRuns", () => {
  const run = (decisions: Record<string, string>, wrong: string[]) => ({
    correct: 0,
    cost: 0,
    mistakes: wrong.map((request_id) => ({ request_id })),
    results: Object.entries(decisions).map(([request_id, c]) => ({ request_id, analysis: got("map", { catalog_instrument_id: c }) })),
  });
  it("flags a labelled request that was right and is now wrong", () => {
    const c = compareRuns(run({ r1: "cat_1", r2: "cat_2" }, ["r2"]), run({ r1: "cat_9", r2: "cat_2" }, ["r1", "r2"]));
    expect(c.regressions).toEqual([{ request_id: "r1", before: "map cat_1", after: "map cat_9" }]);
  });
  it("reports fixes and changes on unlabelled requests, which a person must read", () => {
    const c = compareRuns(run({ r1: "cat_1", u: "cat_5" }, ["r1"]), run({ r1: "cat_2", u: "cat_6" }, []));
    expect(c.fixed.map((x) => x.request_id)).toEqual(["r1"]);
    expect(c.changedUnlabelled.map((x) => x.request_id)).toEqual(["u"]);
  });
});
