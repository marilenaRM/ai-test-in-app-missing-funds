/**
 * The job: one proposal per open request, then auto-approval of what the evaluation shows the job gets right
 * (AUTO_APPROVE=shadow approves nothing and tells the person what it would have approved).
 *
 *   npm run job                      propose + auto-approve
 *   npm run job -- --no-auto-approve propose only (AUTO_APPROVE=off does the same: the kill switch)
 *
 * Safe to run twice: requests that already have a pending proposal are no longer `open`, and every proposal is sent
 * with an Idempotency-Key derived from its content, so a retry after a crash replays instead of creating.
 */
import { Acme } from "./apis.js";
import { loadConfig } from "./config.js";
import { DecisionEngine } from "./decide.js";
import { liveLookups } from "./lookups.js";
import { runJob } from "./pipeline.js";

const cfg = loadConfig();
const acme = new Acme(cfg);
const autoApprove = cfg.AUTO_APPROVE !== "off" && !process.argv.includes("--no-auto-approve");
const shadow = cfg.AUTO_APPROVE === "shadow";
const summary = await runJob({ acme, autoApprove, shadow, makeEngine: () => new DecisionEngine(liveLookups(cfg, acme)) });

console.log(`Proposed: ${summary.proposed.length}`);
console.log(`Auto-approved: ${!autoApprove ? "off" : shadow ? "shadow mode" : summary.autoApproved.length}`);
console.log(`Waiting for a person: ${summary.forPerson.length}`);
for (const f of summary.forPerson) console.log(`  ${f.proposal}: ${f.why}`);
if (summary.skipped.length) console.log(`Skipped:\n${summary.skipped.map((s) => `  ${s.request}: ${s.why}`).join("\n")}`);
if (summary.failed.length) {
  console.log(`Failed (left open, retried next run):\n${summary.failed.map((s) => `  ${s.request}: ${s.error}`).join("\n")}`);
  process.exitCode = 1;
}
