/**
 * What the model reads, scored field by field. The evaluation scores decisions: a misread field that happens not to
 * change a decision on this dataset stays invisible there. Labels (`evals/extraction/labels.json`) were written from
 * the 50 messages alone, before comparing them with the model's answers. Offline: reads the latest evaluation run.
 *
 *   npm run eval:extraction
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { normalize } from "../src/names.js";

interface Read {
  language: string;
  funds_mentioned: number;
  fund_name: string | null;
  share_class: { letter: string | null; currency: string | null; distribution: string | null };
  followup_without_fund: boolean;
  instructions_to_assistant: boolean;
}
type Label = Read & { request_id: string };
interface Run {
  at: string;
  model: string;
  prompt: string;
  results: { request_id: string; analysis?: { proposal: { evidence: { read_from_message?: Read } } } }[];
}

const labels: Label[] = JSON.parse(readFileSync("evals/extraction/labels.json", "utf8"));
const run: Run = JSON.parse(readFileSync("evals/results/latest.json", "utf8"));
const read = new Map(run.results.map((r) => [r.request_id, r.analysis?.proposal.evidence.read_from_message]));

const up = (s: string | null) => s?.toUpperCase() ?? null;
// A fund name is compared without case, accents or punctuation: the rules normalise it the same way.
const FIELDS: Record<string, (r: Read) => unknown> = {
  language: (r) => r.language,
  funds_mentioned: (r) => r.funds_mentioned,
  fund_name: (r) => (r.fund_name === null ? null : normalize(r.fund_name)),
  "share_class.letter": (r) => up(r.share_class.letter),
  "share_class.currency": (r) => up(r.share_class.currency),
  "share_class.distribution": (r) => r.share_class.distribution,
  followup_without_fund: (r) => r.followup_without_fund,
  instructions_to_assistant: (r) => r.instructions_to_assistant,
};

const fields = Object.entries(FIELDS).map(([field, get]) => {
  const mismatches: { request_id: string; expected: unknown; got: unknown }[] = [];
  let n = 0;
  for (const l of labels) {
    const got = read.get(l.request_id);
    if (!got || got.followup_without_fund === undefined) continue;
    n++;
    if (get(got) !== get(l)) mismatches.push({ request_id: l.request_id, expected: get(l), got: get(got) });
  }
  return { field, n, correct: n - mismatches.length, mismatches };
});

const report = { at: new Date().toISOString(), run: run.at, model: run.model, prompt: run.prompt, fields };
mkdirSync("evals/extraction/results", { recursive: true });
writeFileSync("evals/extraction/results/latest.json", `${JSON.stringify(report, null, 2)}\n`);
for (const f of fields) {
  console.log(`${f.field.padEnd(26)} ${f.correct}/${f.n}`);
  for (const m of f.mismatches) console.log(`    ${m.request_id}: expected ${JSON.stringify(m.expected)}, got ${JSON.stringify(m.got)}`);
}
if (fields.some((f) => f.n === 0)) {
  console.error("The latest evaluation run does not record every field the model read: run `npm run eval` first.");
  process.exitCode = 1;
}
