/**
 * Puts in reading order the unlabelled requests whose proposal changed between two evaluation runs, most suspect first.
 * AGENTS.md asks a person to read every one of them after a rule or prompt change: this orders that reading, it does not
 * replace it. The exit code ignores the judge, and nothing it says counts as evidence for auto-approval (ADR 0018).
 *
 *   npm run eval:triage                            the two latest runs
 *   npm run eval:triage -- before.json after.json
 *   npm run eval:triage -- --calibrate             on the latest run: does it flag right proposals, does it catch planted mistakes?
 */
import "dotenv/config";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { ProposalInput } from "../src/apis.js";
import type { Analysis } from "../src/decide.js";
import { firstNameFromReply, JUDGE_MODEL, JUDGE_PROMPT_VERSION, judgeInput, makeJudge, plantMistake, type Verdict } from "./judge.js";
import { compareRuns, type RunFile } from "./score.js";

type Run = Omit<RunFile, "results"> & {
  unlabelled: { request_id: string }[];
  results: { request_id: string; message: string; analysis?: Analysis }[];
};
const RANK: Record<Verdict["verdict"], number> = { breaks_policy: 0, unsure: 1, follows_policy: 2 };
const read = (f: string) => JSON.parse(readFileSync(f, "utf8")) as Run;
const judge = makeJudge(process.env.CACHE_DIR ?? ".cache");

async function verdictFor(message: string, p: ProposalInput, firstName: string | undefined): Promise<Verdict> {
  const input = judgeInput(message, p, firstName);
  if (!input) return { verdict: "unsure", rule: "-", why: "not judged: the first name is unknown, so the message cannot be masked" };
  return judge.judge(input);
}

async function triage(files: string[]) {
  const [before, after] = files.map(read) as [Run, Run];
  const { changedUnlabelled } = compareRuns(before, after);
  const byId = new Map(after.results.map((r) => [r.request_id, r]));
  const rows = [];
  for (const c of changedUnlabelled) {
    const r = byId.get(c.request_id);
    const p = r?.analysis?.proposal;
    const v =
      r && p
        ? await verdictFor(r.message, p, firstNameFromReply(p.client_reply))
        : { verdict: "unsure" as const, rule: "-", why: "no proposal: the job failed on it" };
    rows.push({ ...c, ...v });
  }
  rows.sort((a, b) => RANK[a.verdict] - RANK[b.verdict]);
  console.log(`${files[0]} -> ${files[1]}\n${rows.length} unlabelled request(s) changed. Read every one, in this order:`);
  for (const r of rows) console.log(`  ${r.verdict.padEnd(14)} ${r.request_id}: ${r.before} -> ${r.after}\n${" ".repeat(17)}${r.rule}: ${r.why}`);
}

type Tally = Record<Verdict["verdict"], number>;
const tally = (): Tally => ({ breaks_policy: 0, unsure: 0, follows_policy: 0 });

/** Which proposals of the run are known right, known wrong, or only read by a person (evals/unlabelled.md). */
function groupOf(run: Run, id: string): "labelled right" | "labelled wrong" | "unlabelled" {
  if (run.unlabelled.some((u) => u.request_id === id)) return "unlabelled";
  return run.mistakes.some((m) => m.request_id === id) ? "labelled wrong" : "labelled right";
}

async function calibrate(file: string) {
  const run = read(file);
  const groups = { "labelled right": tally(), "labelled wrong": tally(), unlabelled: tally(), planted: tally() };
  const notes: string[] = [];
  for (const r of run.results) {
    const p = r.analysis?.proposal;
    if (!p) continue;
    const group = groupOf(run, r.request_id);
    // A duplicate carries no reply, hence no first name: it is not judged (verdictFor says so).
    const name = firstNameFromReply(p.client_reply);
    const real = await verdictFor(r.message, p, name);
    groups[group][real.verdict]++;
    if (real.verdict !== (group === "labelled wrong" ? "breaks_policy" : "follows_policy"))
      notes.push(`  ${group}, judged ${real.verdict}: ${r.request_id} ${p.decision} ${p.reason_code ?? ""} (${real.rule}: ${real.why})`);
    // Mistakes are planted only in proposals known to be right: a plant in a wrong one could make it right.
    const wrong = group === "labelled right" ? plantMistake(p) : null;
    if (!wrong || !name) continue;
    const v = await verdictFor(r.message, wrong, name);
    groups.planted[v.verdict]++;
    if (v.verdict !== "breaks_policy")
      notes.push(`  planted, judged ${v.verdict}: ${r.request_id} ${p.decision} -> ${wrong.decision} ${wrong.reason_code ?? ""} (${v.rule}: ${v.why})`);
  }
  console.log(`${file}, judge ${JUDGE_MODEL} ${JUDGE_PROMPT_VERSION}`);
  for (const [g, t] of Object.entries(groups)) console.log(`  ${g.padEnd(15)} ${JSON.stringify(t)}`);
  for (const n of notes) console.log(n);
}

const args = process.argv.slice(2).filter((a) => a !== "--calibrate");
const dir = "evals/results";
const latest = () =>
  readdirSync(dir)
    .filter((f) => /^\d{4}-.*\.json$/.test(f))
    .sort()
    .map((f) => join(dir, f));
if (process.argv.includes("--calibrate")) {
  if (args.length > 1) usage();
  await calibrate(args[0] ?? join(dir, "latest.json"));
} else {
  const files = args.length ? args : latest().slice(-2);
  if (files.length !== 2) usage();
  await triage(files);
}

function usage(): never {
  console.error("Usage: npm run eval:triage [-- before.json after.json] | [-- --calibrate [run.json]] (with no file, the two latest runs)");
  process.exit(2);
}
const s = judge.stats;
console.log(
  `\nJudge: ${s.model_calls} call(s), ${s.cache_hits} cached answer(s)${s.model_calls ? `, ${s.input_tokens} input and ${s.output_tokens} output tokens` : ""}.`,
);
