import type { Analysis } from "../src/decide.js";

export interface QuestionCase {
  id: string;
  message: string;
  /** "ask_client ambiguous", "ask_client not_identified"..., or "identified" when the job must not ask (map or add). */
  expected: string;
  language: "fr" | "en";
  /** What the reply must contain for the client to be able to answer: the candidates, the ISIN quoted... */
  reply_mentions: string[];
  why: string;
}

const fold = (s: string) => s.toLowerCase();

/** What is wrong with a proposal against a case's own labels; empty when the question (or the answer) is the right one. */
export function checkQuestion(c: QuestionCase, p: Analysis["proposal"], firstName: string): string[] {
  const issues: string[] = [];
  const got = [p.decision, p.reason_code].filter(Boolean).join(" ");
  const identified = p.decision === "map" || p.decision === "add";
  if (c.expected === "identified" ? !identified : got !== c.expected) issues.push(`expected ${c.expected}, got ${got}`);
  const reply = p.client_reply ?? "";
  const greeting = c.language === "en" ? `Hello ${firstName},` : `Bonjour ${firstName},`;
  if (!reply.startsWith(greeting)) issues.push(`the reply is not in the client's language (${c.language})`);
  for (const m of c.reply_mentions) if (!fold(reply).includes(fold(m))) issues.push(`the reply does not mention "${m}"`);
  if (p.decision === "ask_client" && (reply.match(/\?/g) ?? []).length !== 1) issues.push("the reply does not ask exactly one question");
  return issues;
}
