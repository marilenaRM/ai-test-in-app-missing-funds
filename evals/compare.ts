/**
 * Compares two evaluation runs request by request (ADR 0009). Fails when a labelled request that was right is now wrong:
 * a rule or prompt change is accepted on this, not by eye.
 *
 *   npm run eval:compare                    the two latest runs
 *   npm run eval:compare -- before.json after.json
 */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { compareRuns, type RunFile } from "./score.js";

const dir = "evals/results";
const files = process.argv.slice(2).length
  ? process.argv.slice(2)
  : readdirSync(dir)
      .filter((f) => /^\d{4}-.*\.json$/.test(f))
      .sort()
      .slice(-2)
      .map((f) => join(dir, f));
if (files.length !== 2) {
  console.error("Need two runs: run `npm run eval` twice, or pass two files.");
  process.exit(2);
}
const [before, after] = files.map((f) => JSON.parse(readFileSync(f as string, "utf8")) as RunFile) as [RunFile, RunFile];
const c = compareRuns(before, after);
console.log(`${files[0]} -> ${files[1]}`);
console.log(`Labelled correct: ${before.correct} -> ${after.correct}; cost: ${before.cost} -> ${after.cost}`);
for (const r of c.regressions) console.log(`  REGRESSION ${r.request_id}: ${r.before} -> ${r.after}`);
for (const r of c.fixed) console.log(`  fixed      ${r.request_id}: ${r.before} -> ${r.after}`);
for (const r of c.changedUnlabelled) console.log(`  changed (unlabelled, read it) ${r.request_id}: ${r.before} -> ${r.after}`);
if (c.regressions.length) process.exitCode = 1;
