/**
 * Search recall: for each labelled request whose right answer names a fund (`add`, `map`), does the RefData search the
 * job makes on the fund name the model read (`limit: 10`, the API's maximum) return that fund? A fund missing from these
 * results can only be asked about or rejected, never found: this bounds what any reordering of the results could gain.
 * Read-only; reads the names from the latest evaluation run, so it needs no model call.
 *
 *   npm run eval:search-recall
 */
import { readFileSync } from "node:fs";
import { z } from "zod";
import { CatalogSchema, RefData } from "../src/apis.js";
import { loadConfig } from "../src/config.js";
import type { Label } from "./score.js";

interface RunResult {
  request_id: string;
  analysis: { proposal: { evidence?: { read_from_message?: { fund_name: string | null } } } };
}

const cfg = loadConfig();
const refdata = new RefData(cfg);
const labels: Label[] = JSON.parse(readFileSync("data/labels.json", "utf8"));
const run: { prompt: string; results: RunResult[] } = JSON.parse(readFileSync("evals/results/latest.json", "utf8"));
const nameOf = new Map(run.results.map((r) => [r.request_id, r.analysis.proposal.evidence?.read_from_message?.fund_name ?? null]));

async function catalogItem(id: string) {
  const res = await fetch(new URL(`/v1/catalog/instruments/${id}`, cfg.ACME_URL), {
    headers: { authorization: `Bearer ${cfg.ACME_AGENT_TOKEN}` },
  });
  if (!res.ok) throw new Error(`catalog ${id}: HTTP ${res.status}`);
  return CatalogSchema.parse(await res.json());
}

const Row = z.object({ request_id: z.string(), decision: z.string(), name: z.string().nullable(), exact: z.number(), family: z.number() });
const rows: z.infer<typeof Row>[] = [];
let withoutTarget = 0;

for (const l of labels) {
  const targetId =
    l.decision === "add"
      ? l.refdata_instrument_id
      : l.decision === "map" && l.catalog_instrument_id
        ? (await catalogItem(l.catalog_instrument_id)).refdata_instrument_id
        : null;
  if (!targetId) {
    withoutTarget++;
    continue;
  }
  const name = nameOf.get(l.request_id) ?? null;
  if (!name) {
    rows.push({ request_id: l.request_id, decision: l.decision, name, exact: -1, family: -1 });
    continue;
  }
  const target = await refdata.instrument(targetId);
  const family = new Set(target.fund_family_id ? (await refdata.shareClasses(target.fund_family_id)).map((c) => c.id) : [target.id]);
  const ids = (await refdata.search(name)).map((r) => r.id);
  // 1-based rank, 0 when absent from the results.
  rows.push({ request_id: l.request_id, decision: l.decision, name, exact: ids.indexOf(target.id) + 1, family: ids.findIndex((id) => family.has(id)) + 1 });
}

const searched = rows.filter((r) => r.name !== null);
const missing = searched.filter((r) => r.family === 0);
const at = (k: number) => searched.filter((r) => r.family > 0 && r.family <= k).length;
console.log(`Prompt ${run.prompt}. ${labels.length} labelled; ${withoutTarget} name no fund (ask, reject, duplicate); ${rows.length} name one.`);
console.log(`No fund name read (ISIN only): ${rows.length - searched.length}. Searched by name: ${searched.length}.`);
console.log(`Fund family in the results: @1 ${at(1)}, @3 ${at(3)}, @5 ${at(5)}, @10 ${at(10)} of ${searched.length}.`);
console.log(
  `Missing from the top 10: ${missing.length}/${searched.length} (${searched.length ? ((100 * missing.length) / searched.length).toFixed(1) : "-"}%).`,
);
const rank = (n: number) => (n > 0 ? String(n) : n === 0 ? "missing" : "n/a");
for (const r of rows) console.log(`  ${r.request_id} ${r.decision.padEnd(4)} family@${rank(r.family)} exact@${rank(r.exact)}  ${r.name ?? "(no name)"}`);
