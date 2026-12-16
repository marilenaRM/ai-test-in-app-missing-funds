import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { JUDGE_PROMPT_VERSION, judgeSystemPrompt } from "../evals/judge.js";
import { PROMPT_VERSION, SYSTEM_PROMPT } from "../src/extract.js";

/**
 * One fingerprint per prompt version (ADR 0004). The extraction cache and the eval results are keyed by PROMPT_VERSION:
 * the same label on two texts would serve stale answers and make comparisons lie.
 * Changed the prompt? Bump PROMPT_VERSION and add its line below (the failure prints the hash).
 */
const FINGERPRINTS: Record<string, string> = {
  "extract-v1": "e8eede63b2efefd01bec55799948e4aed08c26c1792c75c4f74e4676f094a6b4",
  "extract-v2": "b4ad45215b0e1b154da8435a452e1afd7d4a226d6ef4457ec938f32a57c09b82",
};

describe("extraction prompt versioning", () => {
  it("PROMPT_VERSION matches the prompt text", () => {
    const actual = createHash("sha256").update(SYSTEM_PROMPT).digest("hex");
    const expected = FINGERPRINTS[PROMPT_VERSION];
    expect(expected, `unknown PROMPT_VERSION "${PROMPT_VERSION}": add  "${PROMPT_VERSION}": "${actual}"  to FINGERPRINTS`).toBeDefined();
    expect(actual, `prompt text changed but PROMPT_VERSION is still "${PROMPT_VERSION}": bump it`).toBe(expected);
  });
});

// The judge's instructions without the policy (docs/policy.md is part of the cache key, not of the version).
const JUDGE_FINGERPRINTS: Record<string, string> = {
  "judge-v2": "d03c32dfa8f06b6ceb71a1bc72523ce6d268704ca9e21f6bb10ec8ddbe97150f",
};

describe("judge prompt versioning", () => {
  it("JUDGE_PROMPT_VERSION matches the prompt text", () => {
    const actual = createHash("sha256").update(judgeSystemPrompt("")).digest("hex");
    const expected = JUDGE_FINGERPRINTS[JUDGE_PROMPT_VERSION];
    expect(
      expected,
      `unknown JUDGE_PROMPT_VERSION "${JUDGE_PROMPT_VERSION}": add  "${JUDGE_PROMPT_VERSION}": "${actual}"  to JUDGE_FINGERPRINTS`,
    ).toBeDefined();
    expect(actual, `judge prompt changed but JUDGE_PROMPT_VERSION is still "${JUDGE_PROMPT_VERSION}": bump it`).toBe(expected);
  });
});
