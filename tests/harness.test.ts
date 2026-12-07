import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

/** Every rule cites its reason (ADR); a cited ADR must exist and be accepted, so a check never looks arbitrary. */
const DIR = "docs/architecture/decisions";
const adrs = readdirSync(DIR).filter((f) => /^\d{4}-/.test(f) && !f.startsWith("0000"));

describe("rules and their ADRs", () => {
  it("every ADR cited in AGENTS.md exists", () => {
    const cited = [...readFileSync("AGENTS.md", "utf8").matchAll(/ADR (\d{4})/g)].map((m) => m[1]);
    expect(cited.length).toBeGreaterThan(0);
    for (const n of cited)
      expect(
        adrs.some((f) => f.startsWith(`${n}-`)),
        `ADR ${n} cited but missing`,
      ).toBe(true);
  });
  it("every ADR is accepted and says what enforces it", () => {
    for (const f of adrs) {
      const text = readFileSync(`${DIR}/${f}`, "utf8");
      expect(text, f).toMatch(/\*\*Accepted\*\*/);
      expect(text, f).toMatch(/## Enforced by\n\n\S/);
    }
  });
  it("the test files an ADR names exist", () => {
    for (const f of adrs) {
      for (const m of readFileSync(`${DIR}/${f}`, "utf8").matchAll(/`(tests\/[\w./-]+\.ts)`/g)) {
        expect(existsSync(m[1] as string), `${f} names ${m[1]}`).toBe(true);
      }
    }
  });
});
