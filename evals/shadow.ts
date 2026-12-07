/**
 * Shadow mode report (ADR 0013): for each pair on the auto-approval list, how often the person who reviewed the proposal
 * agreed with what the job would have done on its own, since the pair's `since`. A pair may be set to `on` once it has
 * SHADOW_TARGET agreements and no disagreement; commit evals/shadow/latest.json, which tests/autoapprove-evidence.test.ts
 * reads.
 *
 *   npm run shadow:report
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { Acme } from "../src/apis.js";
import { SHADOW_TARGET, shadowTally } from "../src/autoapprove.js";
import { loadConfig } from "../src/config.js";

const acme = new Acme(loadConfig());
const reviewed = [...(await acme.proposals({ status: "approved" })), ...(await acme.proposals({ status: "rejected" }))];
const tally = shadowTally(reviewed);

for (const t of tally) {
  const status = t.disagreed.length
    ? "disagreement: read it, fix the rule, restart the count"
    : t.agreed >= SHADOW_TARGET
      ? "ready to run alone"
      : "keep in shadow";
  console.log(
    `${`${t.decision} via ${t.path}`.padEnd(26)} since ${t.since}  agreed ${String(t.agreed).padStart(3)}/${SHADOW_TARGET}  disagreed ${t.disagreed.length}  ${status}`,
  );
  for (const d of t.disagreed) console.log(`    ${d.proposal}: ${d.note ?? "no note"}`);
}

mkdirSync("evals/shadow", { recursive: true });
writeFileSync("evals/shadow/latest.json", `${JSON.stringify({ at: new Date().toISOString(), target: SHADOW_TARGET, tally }, null, 1)}\n`);
