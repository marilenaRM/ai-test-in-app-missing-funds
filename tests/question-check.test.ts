import { describe, expect, it } from "vitest";
import { checkQuestion, type QuestionCase } from "../evals/question-check.js";
import type { Analysis } from "../src/decide.js";

const proposal = (p: Partial<Analysis["proposal"]>) => ({ decision: "ask_client", rationale: "", evidence: {}, ...p }) as Analysis["proposal"];
const c: QuestionCase = {
  id: "Q",
  message: "",
  expected: "ask_client ambiguous",
  language: "en",
  reply_mentions: ["Altis S&P 500", "Opaline S&P 500"],
  why: "",
};

describe("checkQuestion", () => {
  it("accepts the expected question, in the client's language, naming the candidates", () => {
    const reply = 'Hello Léa,\n\nSeveral funds match "S&P 500 ETF": Altis S&P 500 UCITS ETF, Opaline S&P 500 UCITS ETF. Which one do you hold?';
    expect(checkQuestion(c, proposal({ reason_code: "ambiguous", client_reply: reply }), "Léa")).toEqual([]);
  });
  it("flags a wrong reason, a reply in the wrong language, a missing candidate and a second question", () => {
    const reply = "Bonjour Léa,\n\nNous ne retrouvons pas ce fonds. Altis S&P 500 ? Pouvez-vous nous envoyer son ISIN ?";
    expect(checkQuestion(c, proposal({ reason_code: "not_identified", client_reply: reply }), "Léa")).toEqual([
      "expected ask_client ambiguous, got ask_client not_identified",
      "the reply is not in the client's language (en)",
      'the reply does not mention "Opaline S&P 500"',
      "the reply does not ask exactly one question",
    ]);
  });
  it("flags a question where the instrument was identifiable", () => {
    const control = { ...c, expected: "identified", reply_mentions: [] };
    expect(checkQuestion(control, proposal({ reason_code: "ambiguous", client_reply: "Hello Léa,\n\nWhich one?" }), "Léa")).toEqual([
      "expected identified, got ask_client ambiguous",
    ]);
    expect(checkQuestion(control, proposal({ decision: "add", client_reply: "Hello Léa,\n\nIt is now available." }), "Léa")).toEqual([]);
  });
});
