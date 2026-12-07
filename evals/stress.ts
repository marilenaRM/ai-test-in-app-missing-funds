/**
 * Stress set: messages written to probe what the 30 labels do not cover (ISIN with dashes, other contract-number
 * wording, class words, generic names, injections). Labelled by hand from docs/policy.md, never from the job's output.
 * Runs the rules against the live RefData and catalogue, read-only; duplicates are out of scope (no client history).
 *
 *   npm run eval:stress
 */
import { readFileSync } from "node:fs";
import type { AcmeRequest } from "../src/apis.js";
import { needsPerson } from "../src/autoapprove.js";
import { loadConfig } from "../src/config.js";
import { DecisionEngine } from "../src/decide.js";
import { liveLookups } from "../src/lookups.js";

interface Case {
  id: string;
  message: string;
  /** "map", "add", "reject not_found", "ask_client ambiguous"... ; null while not labelled yet */
  expected: string | null;
}

const cfg = loadConfig();
const lookups = { ...liveLookups(cfg), clientRequests: async () => [] as AcmeRequest[] };
const engine = new DecisionEngine(lookups);
const cases: Case[] = JSON.parse(readFileSync("evals/stress/cases.json", "utf8"));

let ok = 0;
let labelled = 0;
for (const c of cases) {
  const req: AcmeRequest = {
    id: c.id,
    created_at: "2026-11-01T00:00:00Z",
    channel: "app",
    client: { id: `cli_${c.id}`, first_name: "Léa" },
    message: c.message,
    status: "open",
    pending_proposal_id: null,
  };
  const a = await engine.analyse(req);
  const got = [a.proposal.decision, a.proposal.reason_code].filter(Boolean).join(" ");
  const auto = needsPerson(a.proposal) === null;
  const verdict = c.expected === null ? "unlabelled" : c.expected === got || (c.expected === a.proposal.decision && !a.proposal.reason_code) ? "ok" : "MISTAKE";
  if (c.expected !== null) labelled++;
  if (verdict === "ok") ok++;
  const id = a.proposal.refdata_instrument_id ?? a.proposal.catalog_instrument_id ?? "";
  console.log(
    `${c.id.padEnd(4)} ${verdict.padEnd(10)} expected ${String(c.expected).padEnd(28)} got ${`${got} ${id}`.padEnd(32)} path ${a.path}${auto ? " [AUTO]" : ""}`,
  );
}
console.log(`\nStress set: ${ok}/${labelled} labelled cases right.`);
