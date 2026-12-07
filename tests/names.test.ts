import { describe, expect, it } from "vitest";
import type { InstrumentSummary } from "../src/apis.js";
import { matchFamily, nameCoverage } from "../src/names.js";

const fund = (id: string, name: string): InstrumentSummary => ({ id, isin: id, name: `${name} Acc`, share_class: "Acc", asset_type: "etf", status: "active" });
const STOXX = [fund("a", "Aster Euro Stoxx 50 UCITS ETF"), fund("c", "Céleste Euro Stoxx 50 UCITS ETF")];

describe("matchFamily", () => {
  it("finds the fund when the client writes the brand last", () => {
    expect(matchFamily("ETF Euro Stoxx 50 Aster", STOXX).family?.baseName).toBe("Aster Euro Stoxx 50 UCITS ETF");
  });
  it("matches no fund on a name without a brand, and says every fund it fits", () => {
    const m = matchFamily("ETF Euro Stoxx 50", STOXX);
    expect(m.family).toBeUndefined();
    expect(m.candidates.filter((c) => c.coverage >= 0.75)).toHaveLength(2);
  });
  it("does not take another brand's fund for the same name", () => {
    expect(matchFamily("Saphir Euro Stoxx 50", STOXX).family).toBeUndefined();
  });
});

describe("nameCoverage", () => {
  it("is the share of the client's words found in the fund's name, typos included", () => {
    expect(nameCoverage("Corvus Sante Innov", "Corvus Santé Innovation")).toBeCloseTo(2 / 3);
    expect(nameCoverage("Corvus Sante Innov", "Iroise Small Caps France")).toBe(0);
  });
});
