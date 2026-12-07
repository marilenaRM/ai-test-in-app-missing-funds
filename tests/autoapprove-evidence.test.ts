import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { AUTO_APPROVE, CONFLICT_TARGET, MIN_EXAMPLES, SHADOW_ONLY, SHADOW_TARGET, type ShadowCount } from "../src/autoapprove.js";
import { loadConfig } from "../src/config.js";
import { PROMPT_VERSION } from "../src/extract.js";

/**
 * A pair that runs alone (`on`) must be backed by evidence, questions to the client included (ADR 0018):
 * - SHADOW_TARGET agreements and no disagreement in the committed shadow tally (evals/shadow/latest.json,
 *   `npm run shadow:report`) counted since the pair's current `since`; or
 * - MIN_EXAMPLES labelled examples on its path in the latest evaluation, all correct, and, on the `isin` path, the
 *   conflict set (`npm run eval:conflicts`) with CONFLICT_TARGET conflicts and none missed. Both files must come from the
 *   prompt and the model the job runs today. A pair in SHADOW_ONLY can only take the first route.
 * A pair in `shadow` does nothing alone and needs no evidence.
 */
interface Evidence {
  model: string;
  prompt: string;
}
const read = <T>(file: string) => JSON.parse(readFileSync(file, "utf8")) as T;
const latest = read<Evidence & { cells: { decision: string; path: string; n: number; correct: number }[] }>("evals/results/latest.json");
const conflicts = read<Evidence & { conflict: { n: number; correct: number }; missed: string[] }>("evals/conflicts/results/latest.json");
const SHADOW = "evals/shadow/latest.json";
const tally: ShadowCount[] = existsSync(SHADOW) ? read<{ tally: ShadowCount[] }>(SHADOW).tally : [];
const current = { model: loadConfig({}).MODEL, prompt: PROMPT_VERSION };
const isCurrent = (e: Evidence) => e.model === current.model && e.prompt === current.prompt;

describe("auto-approval is backed by the evidence", () => {
  for (const rule of AUTO_APPROVE.filter((r) => r.mode === "on")) {
    it(`${rule.decision} via ${rule.path}`, () => {
      const t = tally.find((s) => s.decision === rule.decision && s.path === rule.path && s.since === rule.since);
      const shadowed = (t?.agreed ?? 0) >= SHADOW_TARGET && t?.disagreed.length === 0;
      const cell = latest.cells.find((c) => c.decision === rule.decision && c.path === rule.path);
      const labelled = isCurrent(latest) && (cell?.n ?? 0) >= MIN_EXAMPLES && cell?.correct === cell?.n;
      const conflictStep = rule.path !== "isin" || (isCurrent(conflicts) && conflicts.conflict.n >= CONFLICT_TARGET && conflicts.missed.length === 0);
      const measured = labelled && conflictStep && !SHADOW_ONLY.some((s) => s.decision === rule.decision && s.path === rule.path);
      expect(
        shadowed || measured,
        `needs ${SHADOW_TARGET} agreements in shadow mode, or ${MIN_EXAMPLES} correct labelled examples and (isin path) ${CONFLICT_TARGET} conflicts with none missed, from ${current.prompt} on ${current.model}`,
      ).toBe(true);
    });
  }

  it("lists each pair once", () => {
    const keys = AUTO_APPROVE.map((r) => `${r.decision}|${r.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
});
