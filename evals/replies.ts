import type { Analysis } from "../src/decide.js";

/**
 * Checks on the reply each proposal would send, run on every request (labelled or not): a reply reaches the client, so a
 * right decision with a wrong reply is still a mistake. The checks need no label: they compare the reply with the
 * request and with what the proposal itself found.
 */
type Ev = {
  read_from_message?: { language?: string };
  isins_in_message?: { isin: string; raw: string }[];
  refdata?: { isin?: string };
  catalog?: { isin?: string };
};

const ADVICE = /conseill|recommand|garanti|nous vous sugg|advi[cs]e|recommend|guarantee|we suggest/i;
const MANUAL = /actif manuel|manual asset/i;
const UNKNOWN_ISIN = /ne trouvons pas l'ISIN|cannot find the ISIN/i;

export function checkReply(p: Analysis["proposal"], firstName: string): string[] {
  const reply = p.client_reply ?? "";
  const ev = (p.evidence ?? {}) as Ev;
  if (p.decision === "duplicate") return reply ? ["a duplicate sends no reply"] : [];
  if (!reply) return ["no reply"];
  const issues: string[] = [];
  const lang = ev.read_from_message?.language;
  const greeting = lang === "en" ? `Hello ${firstName},` : `Bonjour ${firstName},`;
  if (!reply.startsWith(greeting)) issues.push(`does not open with "${greeting}"`);
  if (ADVICE.test(reply)) issues.push("sounds like advice or a promise");
  const isin = p.decision === "add" ? ev.refdata?.isin : p.decision === "map" ? ev.catalog?.isin : undefined;
  if (isin && !reply.includes(isin)) issues.push(`does not give the ISIN ${isin}`);
  if (p.decision === "reject" && !MANUAL.test(reply)) issues.push("a reject does not suggest a manual asset");
  if (p.decision === "ask_client" && (p.reason_code === "invalid_isin" || p.reason_code === "conflicting_information")) {
    const asked = ev.isins_in_message?.[0];
    if (asked && !reply.includes(asked.isin) && !reply.includes(asked.raw)) issues.push(`does not quote the ISIN ${asked.raw}`);
  }
  // The reply must say what was found: an ISIN RefData does not know is not "another fund".
  if (p.reason_code === "conflicting_information" && /unknown to RefData/.test(p.rationale) !== UNKNOWN_ISIN.test(reply))
    issues.push("the reply does not describe the conflict the rationale found");
  return issues;
}
