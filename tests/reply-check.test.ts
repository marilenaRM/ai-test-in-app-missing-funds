import { describe, expect, it } from "vitest";
import { checkReply } from "../evals/replies.js";
import type { Analysis } from "../src/decide.js";

const proposal = (p: Partial<Analysis["proposal"]>) => ({ decision: "ask_client", rationale: "", evidence: {}, ...p }) as Analysis["proposal"];

describe("checkReply", () => {
  it("accepts a reply that greets the client in their language and quotes the ISIN", () => {
    const p = proposal({
      decision: "add",
      client_reply: "Hello Léa,\n\nFund (ISIN LU2500201145) is now available.",
      evidence: { read_from_message: { language: "en" }, refdata: { isin: "LU2500201145" } },
    });
    expect(checkReply(p, "Léa")).toEqual([]);
  });
  it("flags a reply that describes an unknown ISIN as another fund (req_d77b9d)", () => {
    const p = proposal({
      reason_code: "conflicting_information",
      rationale: "ISIN FR0087659076 is valid but unknown to RefData, while the name designates a fund RefData knows.",
      client_reply: "Bonjour Léa,\n\nL'ISIN FR0087659076 et le nom ne correspondent pas au même fonds.",
      evidence: { isins_in_message: [{ isin: "FR0087659076", raw: "FR0087659076" }] },
    });
    expect(checkReply(p, "Léa")).toEqual(["the reply does not describe the conflict the rationale found"]);
  });
  it("flags a missing reply, a wrong first name, advice and a reject without the manual asset", () => {
    expect(checkReply(proposal({ client_reply: undefined }), "Léa")).toEqual(["no reply"]);
    const p = proposal({ decision: "reject", client_reply: "Bonjour Paul,\n\nNous vous recommandons un autre fonds." });
    expect(checkReply(p, "Léa")).toEqual(['does not open with "Bonjour Léa,"', "sounds like advice or a promise", "a reject does not suggest a manual asset"]);
  });
  it("expects no reply for a duplicate", () => {
    expect(checkReply(proposal({ decision: "duplicate", client_reply: undefined }), "Léa")).toEqual([]);
  });
});
