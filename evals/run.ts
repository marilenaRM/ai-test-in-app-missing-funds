/**
 * Evaluation: runs the decision rules on every request of the queue, read-only (nothing is proposed),
 * and compares them with data/labels.json. Run it on a fresh sandbox: the labels describe the initial state.
 *
 *   npm run eval            -> report on stdout + evals/results/latest.json
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Acme, RefData } from "../src/apis.js";
import { loadConfig } from "../src/config.js";
import { type Analysis, DecisionEngine } from "../src/decide.js";
import { CachedModelExtractor, PROMPT_VERSION } from "../src/extract.js";
import { liveLookups } from "../src/lookups.js";
import { checkReply } from "./replies.js";
import { costOf, type Label, score } from "./score.js";

const cfg = loadConfig();
const acme = new Acme(cfg);
// Kept so the run file says whether the model answered or the cache did: a stability check needs model calls.
const extractor = new CachedModelExtractor(cfg);
const engine = new DecisionEngine(liveLookups(cfg, acme, new RefData(cfg), extractor));
// `npm run eval -- --labels other.json` for another dataset's labels.
const labelsArg = process.argv.indexOf("--labels");
const labelsFile = labelsArg > 0 ? (process.argv[labelsArg + 1] ?? "") : "data/labels.json";
const labels: Label[] = JSON.parse(readFileSync(labelsFile, "utf8"));
const byId = new Map(labels.map((l) => [l.request_id, l]));

// The labels describe the initial queue and catalogue: an earlier job run changes both (adds, resolved requests).
if ((await acme.proposals()).length > 0) {
  console.error("The sandbox already has proposals: the labels describe its initial state. Run `docker compose restart acme` first.");
  process.exit(2);
}
const requests = (await acme.requests()).sort((a, b) => a.created_at.localeCompare(b.created_at));
const results: { request_id: string; message: string; analysis?: Analysis; error?: string }[] = [];
for (const r of requests) {
  try {
    results.push({ request_id: r.id, message: r.message, analysis: await engine.analyse(r) });
  } catch (e) {
    results.push({ request_id: r.id, message: r.message, error: e instanceof Error ? e.message : String(e) });
  }
}

const report = score(results, byId);
const firstNames = new Map(requests.map((r) => [r.id, r.client.first_name]));
// Every request, labelled or not: a right decision with a wrong reply still reaches the client wrong.
const replyIssues = results.flatMap((r) =>
  r.analysis ? checkReply(r.analysis.proposal, firstNames.get(r.request_id) ?? "").map((issue) => ({ request_id: r.request_id, issue })) : [],
);
mkdirSync("evals/results", { recursive: true });
const out = JSON.stringify(
  { at: new Date().toISOString(), model: cfg.MODEL, prompt: PROMPT_VERSION, extraction: extractor.stats, ...report, replyIssues, results },
  null,
  1,
);
// One file per run, so two runs can be compared (npm run eval:compare), and latest.json for quick reading.
writeFileSync(`evals/results/${new Date().toISOString().replace(/[:.]/g, "-")}-${PROMPT_VERSION}.json`, out);
// latest.json backs the auto-approval list (tests/autoapprove-evidence.test.ts): a run where the job could not decide
// (a bad API key, a RefData outage) must not replace it.
// Nor must another dataset's labels (`--labels`): latest.json is the evidence on the dataset the list was written from.
const errors = results.filter((r) => r.error);
const ownLabels = labelsFile === "data/labels.json";
if (!errors.length && ownLabels) writeFileSync("evals/results/latest.json", out);

const pct = (a: number, b: number) => (b ? `${Math.round((100 * a) / b)}%` : "-");
console.log(`\nLabelled: ${report.correct}/${report.labelled} correct (${pct(report.correct, report.labelled)}), weighted cost of mistakes: ${report.cost}`);
console.log("\nBy (decision, path) proposed, on the labelled set: what auto-approval rests on");
for (const c of report.cells) console.log(`  ${c.decision.padEnd(11)} ${c.path.padEnd(22)} ${c.correct}/${c.n} correct`);
if (report.mistakes.length) {
  console.log("\nMistakes, most costly first");
  for (const m of report.mistakes) console.log(`  [cost ${costOf(m.kind)}] ${m.request_id} ${m.kind}: expected ${m.expected}, got ${m.got} (path ${m.path})`);
}
const st = extractor.stats;
console.log(
  `\nModel: ${st.model_calls} call(s), ${st.cache_hits} cached answer(s)${st.model_calls ? `, ${st.input_tokens} input and ${st.output_tokens} output tokens` : ""}. A stability check needs a run with no cached answer (CACHE_DIR=<empty folder>).`,
);
console.log(`\nReplies: ${replyIssues.length ? `${replyIssues.length} issue(s)` : "no issue"} on ${results.length} requests`);
for (const r of replyIssues) console.log(`  ${r.request_id}: ${r.issue}`);
if (!ownLabels) console.log(`\nLabels from ${labelsFile}: evals/results/latest.json (the evidence behind the auto-approval list) was left as it was.`);
console.log(`\nUnlabelled (${report.unlabelled.length}): read them, see evals/unlabelled.md`);
for (const u of report.unlabelled) console.log(`  ${u.request_id} ${u.got.padEnd(40)} ${u.path}`);
if (errors.length) {
  console.log(`\nErrors: ${errors.map((e) => `${e.request_id}: ${e.error?.slice(0, 160)}`).join("\n  ")}`);
  console.error(`\n${errors.length} request(s) could not be decided: evals/results/latest.json was not updated.`);
  process.exitCode = 1;
}
