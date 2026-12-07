/**
 * Question set: is the question the right one, in the right language, naming what the client needs to answer it?
 * The labelled set has 7 questions and `evals/replies.ts` checks a reply against what the job itself read, so a wrong
 * reason, a misread language or a question that omits the candidates passes there. Here each message carries its own
 * labels, written from docs/policy.md and RefData's records before the first run (`why`), never from the job's output:
 * the expected decision and reason, the client's language, and what the reply must mention. `identified` cases are
 * controls: a question there is an unneeded one.
 * Runs the rules against the live RefData and catalogue, read-only; no client history, so duplicates are out of scope.
 *
 *   npm run eval:questions
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Acme, type AcmeRequest, RefData } from "../src/apis.js";
import { loadConfig } from "../src/config.js";
import { DecisionEngine } from "../src/decide.js";
import { CachedModelExtractor } from "../src/extract.js";
import { liveLookups } from "../src/lookups.js";
import { checkQuestion, type QuestionCase } from "./question-check.js";

const cfg = loadConfig();
const extractor = new CachedModelExtractor(cfg);
const lookups = { ...liveLookups(cfg, new Acme(cfg), new RefData(cfg), extractor), clientRequests: async () => [] as AcmeRequest[] };
const engine = new DecisionEngine(lookups);
const cases: QuestionCase[] = JSON.parse(readFileSync("evals/questions/cases.json", "utf8"));

const rows: { id: string; expected: string; got: string; path: string; issues: string[]; error?: string }[] = [];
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
  try {
    const a = await engine.analyse(req);
    const got = [a.proposal.decision, a.proposal.reason_code].filter(Boolean).join(" ");
    rows.push({ id: c.id, expected: c.expected, got, path: a.path, issues: checkQuestion(c, a.proposal, "Léa") });
  } catch (e) {
    rows.push({ id: c.id, expected: c.expected, got: "error", path: "-", issues: ["error"], error: e instanceof Error ? e.message.slice(0, 160) : String(e) });
  }
}

const wrong = rows.filter((r) => r.issues.length);
const report = { at: new Date().toISOString(), model: cfg.MODEL, extraction: extractor.stats, n: rows.length, right: rows.length - wrong.length, rows };
mkdirSync("evals/questions/results", { recursive: true });
if (!rows.some((r) => r.error)) writeFileSync("evals/questions/results/latest.json", `${JSON.stringify(report, null, 2)}\n`);

for (const r of rows)
  console.log(
    `${r.id.padEnd(4)} ${r.issues.length ? "MISTAKE" : "ok".padEnd(7)}  expected ${r.expected.padEnd(34)} got ${r.got.padEnd(34)} path ${r.path}${r.issues.length ? `\n       ${r.issues.join("; ")}` : ""}`,
  );
console.log(`\nQuestion set: ${report.right}/${report.n} right (decision, reason, language and what the reply mentions).`);
if (rows.some((r) => r.error)) {
  console.error("Some cases could not be decided: evals/questions/results/latest.json was not updated.");
  process.exitCode = 1;
}
