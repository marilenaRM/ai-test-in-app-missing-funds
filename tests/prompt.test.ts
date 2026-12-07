import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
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
