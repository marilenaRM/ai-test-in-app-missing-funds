/**
 * Search recall: when the right answer names a fund, does the RefData search the job makes on the fund name the model
 * read (`limit: 10`, the API's maximum) return that fund? A fund missing from these results can only be asked about or
 * rejected, never found: this bounds what any reordering of the results could gain. Read-only.
 *
 * Three sets, each with the expected fund taken from its own labels, never from the job's output:
 * - labelled queue: `add` and `map` requests (names read from the latest evaluation run, no model call);
 * - conflict set: messages that name the ISIN's own fund, or another class of it: the ISIN's fund family;
 * - question set: `identified` controls (the ISIN the reply must quote) and generic names that fit several funds
 *   (every candidate the reply must name: a candidate missing from the results cannot be offered to the client).
 * The last two run each message through the rules as `eval:conflicts` and `eval:questions` do, for the name the model
 * reads (model calls on an empty cache, kept in `.cache/`).
 *
 *   npm run eval:search-recall
 */
import { readFileSync } from "node:fs";
import { z } from "zod";
import { Acme, type AcmeRequest, CatalogSchema, RefData } from "../src/apis.js";
import { loadConfig } from "../src/config.js";
import { DecisionEngine } from "../src/decide.js";
import { CachedModelExtractor } from "../src/extract.js";
import { extractIsins } from "../src/isin.js";
import { liveLookups } from "../src/lookups.js";
import { normalize } from "../src/names.js";
import type { QuestionCase } from "./question-check.js";
import type { Label } from "./score.js";

interface RunResult {
  request_id: string;
  analysis: { proposal: { evidence?: { read_from_message?: { fund_name: string | null } } } };
}
interface ConflictCase {
  id: string;
  message: string;
  expected: "isin" | "conflict";
  why: string;
}
/** What to look for in the results: a fund family (by instrument ids), or a fund named in a label. */
type Target = { ids: Set<string> } | { name: string };
/** 1-based rank of each target in the results, 0 when missing; null when no fund name was read (ISIN only). */
interface Row {
  set: string;
  id: string;
  name: string | null;
  ranks: number[] | null;
}

const cfg = loadConfig();
const refdata = new RefData(cfg);
const extractor = new CachedModelExtractor(cfg);
const engine = new DecisionEngine({ ...liveLookups(cfg, new Acme(cfg), refdata, extractor), clientRequests: async () => [] as AcmeRequest[] });

async function catalogItem(id: string) {
  const res = await fetch(new URL(`/v1/catalog/instruments/${id}`, cfg.ACME_URL), {
    headers: { authorization: `Bearer ${cfg.ACME_AGENT_TOKEN}` },
  });
  if (!res.ok) throw new Error(`catalog ${id}: HTTP ${res.status}`);
  return CatalogSchema.parse(await res.json());
}

async function familyOf(instrumentId: string): Promise<Target> {
  const target = await refdata.instrument(instrumentId);
  return { ids: new Set(target.fund_family_id ? (await refdata.shareClasses(target.fund_family_id)).map((c) => c.id) : [target.id]) };
}

async function familyOfIsin(isin: string): Promise<Target> {
  const found = await refdata.byIsin(isin);
  if (!found) throw new Error(`${isin} is unknown to RefData: the case's label does not hold`);
  return familyOf(found.id);
}

async function measure(set: string, id: string, name: string | null, targets: Target[]): Promise<Row> {
  if (!name) return { set, id, name, ranks: null };
  const results = await refdata.search(name);
  const ranks = targets.map((t) => results.findIndex((r) => ("ids" in t ? t.ids.has(r.id) : normalize(r.name).includes(normalize(t.name)))) + 1);
  return { set, id, name, ranks };
}

/** The fund name the model reads, through the same redaction and rules as the job. */
async function nameRead(id: string, message: string): Promise<string | null> {
  const req: AcmeRequest = {
    id,
    created_at: "2026-11-01T00:00:00Z",
    channel: "app",
    client: { id: `cli_${id}`, first_name: "Léa" },
    message,
    status: "open",
    pending_proposal_id: null,
  };
  const evidence = ReadName.parse((await engine.analyse(req)).proposal.evidence ?? {});
  return evidence.read_from_message?.fund_name ?? null;
}

const ReadName = z.object({ read_from_message: z.object({ fund_name: z.string().nullable() }).optional() });
const rows: Row[] = [];

// Labelled queue.
const labels: Label[] = JSON.parse(readFileSync("data/labels.json", "utf8"));
const run: { results: RunResult[] } = JSON.parse(readFileSync("evals/results/latest.json", "utf8"));
const nameOf = new Map(run.results.map((r) => [r.request_id, r.analysis.proposal.evidence?.read_from_message?.fund_name ?? null]));
for (const l of labels) {
  const targetId =
    l.decision === "add"
      ? l.refdata_instrument_id
      : l.decision === "map" && l.catalog_instrument_id
        ? (await catalogItem(l.catalog_instrument_id)).refdata_instrument_id
        : null;
  if (targetId) rows.push(await measure("labelled", l.request_id, nameOf.get(l.request_id) ?? null, [await familyOf(targetId)]));
}

// Conflict set: the name designates the ISIN's own fund (any class). Left out: names unknown to RefData, messages with
// no fund name, and conflicts with another fund, whose label names a brand but no instrument.
const conflicts: ConflictCase[] = JSON.parse(readFileSync("evals/conflicts/cases.json", "utf8"));
const ownFund = (c: ConflictCase) =>
  c.expected === "isin" ? !/unknown|no fund name|generic/.test(c.why) : /^(class|letter|USD|EUR|accumulation|distribution|Acc|C Dist|I Acc)\b/.test(c.why);
for (const c of conflicts.filter(ownFund)) {
  const [isin] = extractIsins(c.message).funds;
  if (!isin) throw new Error(`${c.id}: no ISIN read from the message`);
  rows.push(await measure("conflicts", c.id, await nameRead(c.id, c.message), [await familyOfIsin(isin.isin)]));
}

// Question set: controls the job must identify, and generic names whose every candidate the reply must name.
const questions: QuestionCase[] = JSON.parse(readFileSync("evals/questions/cases.json", "utf8"));
for (const q of questions) {
  const [isin] = q.reply_mentions;
  if (q.expected === "identified" && isin) {
    rows.push(await measure("questions", q.id, await nameRead(q.id, q.message), [await familyOfIsin(isin)]));
  } else if (/generic name/.test(q.why)) {
    rows.push(
      await measure(
        "questions",
        q.id,
        await nameRead(q.id, q.message),
        q.reply_mentions.map((name) => ({ name })),
      ),
    );
  }
}

const pct = (n: number, d: number) => (d ? `${((100 * n) / d).toFixed(1)}%` : "-");
for (const set of ["labelled", "conflicts", "questions", "all"]) {
  const of = rows.filter((r) => set === "all" || r.set === set);
  const searched = of.flatMap((r) => r.ranks ?? []);
  const missing = searched.filter((k) => k === 0).length;
  const at = (k: number) => searched.filter((x) => x > 0 && x <= k).length;
  console.log(
    `${set.padEnd(9)} ${of.length} cases, ${of.filter((r) => !r.ranks).length} with no name read; ${searched.length} expected funds searched: ` +
      `@1 ${at(1)}, @3 ${at(3)}, @10 ${at(10)}; missing from the top 10 ${missing}/${searched.length} (${pct(missing, searched.length)})`,
  );
}
console.log(`Model: ${extractor.stats.model_calls} calls, ${extractor.stats.cache_hits} cached answers.`);
const rank = (n: number) => (n > 0 ? String(n) : "MISSING");
for (const r of rows.filter((r) => r.ranks?.some((k) => k !== 1))) {
  console.log(`  ${r.set} ${r.id} [${(r.ranks ?? []).map(rank).join(", ")}]  ${r.name}`);
}
