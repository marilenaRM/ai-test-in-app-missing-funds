/**
 * Conflict set: the one model step the ISIN paths rest on (ADR 0016). Each message gives a valid ISIN RefData knows and
 * a fund name; the label says whether policy rule 3 makes it a question (`conflict`: another class or another fund) or
 * lets the ISIN decide (`isin`: misspelled, same class, or a name RefData does not know). Labels come from how each
 * message was written against RefData's records (`why`), never from the job's output.
 * Runs the rules against the live RefData and catalogue, read-only.
 *
 *   npm run eval:conflicts
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Acme, type AcmeRequest, RefData } from "../src/apis.js";
import { loadConfig } from "../src/config.js";
import { DecisionEngine } from "../src/decide.js";
import { CachedModelExtractor, PROMPT_VERSION } from "../src/extract.js";
import { liveLookups } from "../src/lookups.js";

interface Case {
  id: string;
  message: string;
  expected: "isin" | "conflict";
  why: string;
}

const cfg = loadConfig();
const extractor = new CachedModelExtractor(cfg);
const lookups = { ...liveLookups(cfg, new Acme(cfg), new RefData(cfg), extractor), clientRequests: async () => [] as AcmeRequest[] };
const engine = new DecisionEngine(lookups);
const cases: Case[] = JSON.parse(readFileSync("evals/conflicts/cases.json", "utf8"));

const rows: { id: string; expected: string; got: string; path: string; ok: boolean; error?: string }[] = [];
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
    const got = a.proposal.reason_code === "conflicting_information" ? "conflict" : a.path === "isin" ? "isin" : "other";
    rows.push({ id: c.id, expected: c.expected, got, path: a.path, ok: got === c.expected });
  } catch (e) {
    rows.push({ id: c.id, expected: c.expected, got: "error", path: "-", ok: false, error: e instanceof Error ? e.message.slice(0, 160) : String(e) });
  }
}

const count = (exp: string) => {
  const r = rows.filter((x) => x.expected === exp);
  return { n: r.length, correct: r.filter((x) => x.ok).length };
};
// A missed conflict is the costly mistake: the ISIN decides and a map, add or reject may run alone.
const missed = rows.filter((r) => r.expected === "conflict" && r.got === "isin");
const report = {
  at: new Date().toISOString(),
  model: cfg.MODEL,
  prompt: PROMPT_VERSION,
  extraction: extractor.stats,
  conflict: count("conflict"),
  isin: count("isin"),
  missed: missed.map((m) => m.id),
  rows,
};
mkdirSync("evals/conflicts/results", { recursive: true });
if (!rows.some((r) => r.error)) writeFileSync("evals/conflicts/results/latest.json", `${JSON.stringify(report, null, 2)}\n`);

for (const r of rows)
  console.log(
    `${r.id.padEnd(4)} ${r.ok ? "ok" : "MISTAKE".padEnd(7)}  expected ${r.expected.padEnd(8)} got ${r.got.padEnd(8)} path ${r.path}${r.error ? `  ${r.error}` : ""}`,
  );
console.log(`\nConflicts caught: ${report.conflict.correct}/${report.conflict.n}; ISIN left to decide: ${report.isin.correct}/${report.isin.n}`);
console.log(`Missed conflicts (the ISIN would decide on its own): ${missed.length ? missed.map((m) => m.id).join(", ") : "none"}`);
if (rows.some((r) => r.error)) {
  console.error("Some cases could not be decided: evals/conflicts/results/latest.json was not updated.");
  process.exitCode = 1;
}
