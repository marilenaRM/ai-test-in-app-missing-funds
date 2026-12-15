import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { CachedJudge, firstNameFromReply, judgeInput, plantMistake } from "../evals/judge.js";
import type { ProposalInput } from "../src/apis.js";

const map: ProposalInput = {
  decision: "map",
  catalog_instrument_id: "fin_1",
  rationale: "ISIN FR0072669924 is in the catalogue",
  client_reply: "Bonjour Émilie,\n\nLe fonds est déjà disponible.\n\nL'équipe Acme",
  evidence: {
    path: "isin",
    flags: [],
    read_from_message: { fund_name: "Tanagra" },
    refdata: { id: "ref_1" },
    catalog: { id: "fin_1", refdata_instrument_id: "ref_1" },
    note: "Émilie",
  },
};

function fakeClient(answer: { stop_reason: string; text: string }) {
  const calls: unknown[] = [];
  const client = {
    messages: {
      create: async (params: unknown) => {
        calls.push(params);
        return { stop_reason: answer.stop_reason, content: [{ type: "text", text: answer.text }], usage: { input_tokens: 10, output_tokens: 5 } };
      },
    },
  };
  return { client: client as never, calls };
}

describe("judge input", () => {
  it("reads the first name from the reply template", () => {
    expect(firstNameFromReply(map.client_reply)).toBe("Émilie");
    expect(firstNameFromReply("Hello Sam,\n\n...")).toBe("Sam");
    expect(firstNameFromReply(undefined)).toBeUndefined();
  });
  it("masks the first name in the message and the evidence, and leaves out the rationale and the reply", () => {
    const input = judgeInput("Merci, Émilie (emilie@mail.fr)", map, "Émilie") ?? "";
    expect(input).not.toContain("Émilie");
    expect(input).not.toContain("emilie@mail.fr");
    expect(input).not.toContain(map.rationale);
    expect(input).not.toContain("déjà disponible");
    expect(input).toContain('"decision":"map"');
  });
  it("leaves out the job's own conclusions: path, flags and the extractor's reading", () => {
    const input = judgeInput("FR0072669924", map, "Émilie") ?? "";
    expect(input).not.toContain('"path"');
    expect(input).not.toContain('"flags"');
    expect(input).not.toContain("read_from_message");
    expect(input).toContain("ref_1");
  });
  it("is not built without a first name: the message could not be masked", () => {
    expect(judgeInput("Merci, Émilie", map, undefined)).toBeUndefined();
    // redactForModel does not mask a one-letter name.
    expect(judgeInput("Merci, A", map, "A")).toBeUndefined();
  });
});

describe("plantMistake", () => {
  it("turns a map into an add of the same instrument", () => {
    expect(plantMistake(map)).toMatchObject({ decision: "add", refdata_instrument_id: "ref_1" });
  });
  it("turns a bad check digit into a reject instead of a question", () => {
    expect(plantMistake({ ...map, decision: "ask_client", reason_code: "invalid_isin", evidence: {} })).toMatchObject({
      decision: "reject",
      reason_code: "not_found",
    });
  });
  it("plants nothing in a duplicate", () => {
    expect(plantMistake({ ...map, decision: "duplicate", duplicate_of: "req_1" })).toBeNull();
  });
});

describe("CachedJudge", () => {
  const verdict = { verdict: "follows_policy", rule: "rule 1", why: "the ISIN decides" };
  it("asks the model once per input", async () => {
    const { client, calls } = fakeClient({ stop_reason: "end_turn", text: JSON.stringify(verdict) });
    const j = new CachedJudge("policy", mkdtempSync(join(tmpdir(), "judge-")), client);
    expect(await j.judge("x")).toEqual(verdict);
    await j.judge("x");
    expect(calls).toHaveLength(1);
  });
  it("orders an unanswered request as unsure and asks again next time", async () => {
    for (const answer of [
      { stop_reason: "refusal", text: "" },
      { stop_reason: "end_turn", text: "not json" },
    ]) {
      const { client, calls } = fakeClient(answer);
      const j = new CachedJudge("policy", mkdtempSync(join(tmpdir(), "judge-")), client);
      expect((await j.judge("x")).verdict).toBe("unsure");
      await j.judge("x");
      expect(calls).toHaveLength(2);
    }
  });
  it("orders a failed call as unsure instead of stopping the triage", async () => {
    const client = { messages: { create: async () => Promise.reject(new Error("network down")) } } as never;
    const j = new CachedJudge("policy", mkdtempSync(join(tmpdir(), "judge-")), client);
    expect(await j.judge("x")).toMatchObject({ verdict: "unsure", why: expect.stringContaining("network down") });
  });
});
