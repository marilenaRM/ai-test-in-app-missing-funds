import type { Analysis } from "../src/decide.js";

export interface Label {
  request_id: string;
  decision: string;
  refdata_instrument_id: string | null;
  catalog_instrument_id: string | null;
  duplicate_of: string | null;
  reason_code: string | null;
}

/**
 * What a mistake costs, from docs/volumes.md. Higher is worse.
 * A wrong add pollutes the shared catalogue (an engineer cleans it up); a wrong map silently tracks the wrong price;
 * a wrong reject loses a client; a wrong or unneeded question reaches the client (ADR 0014 raised it from 1 and 2 to 3).
 */
export type MistakeKind = "error" | "wrong_add" | "wrong_map" | "wrong_reject" | "wrong_duplicate" | "wrong_ask" | "unneeded_ask" | "wrong_reason";
const COST: Record<MistakeKind, number> = {
  error: 10, // the job could not decide: on a new dataset this must be as visible as the worst mistake
  wrong_add: 10, // shared catalogue, engineer clean-up
  wrong_map: 8, // client tracks the wrong price and fees without knowing
  wrong_reject: 6, // wrong answer, possible churn
  wrong_duplicate: 5, // the client never gets their own answer
  wrong_ask: 3, // a question, but the wrong one: it reaches the client (ADR 0014)
  unneeded_ask: 3, // a question we did not need to ask: it reaches the client too (ADR 0014)
  wrong_reason: 1, // right decision, wrong reason code
};
export const costOf = (k: MistakeKind) => COST[k];

const key = (d: {
  decision: string;
  refdata_instrument_id?: string | null;
  catalog_instrument_id?: string | null;
  duplicate_of?: string | null;
  reason_code?: string | null;
}) => [d.decision, d.refdata_instrument_id ?? d.catalog_instrument_id ?? d.duplicate_of ?? d.reason_code ?? ""].join(" ");

function classify(label: Label, got: Analysis["proposal"]): MistakeKind {
  if (got.decision === label.decision)
    return got.decision === "ask_client" ? "wrong_ask" : got.decision === "reject" ? "wrong_reason" : (`wrong_${got.decision}` as MistakeKind);
  if (got.decision === "ask_client") return "unneeded_ask";
  return `wrong_${got.decision}` as MistakeKind;
}

export function score(results: { request_id: string; analysis?: Analysis; error?: string }[], labels: Map<string, Label>) {
  let correct = 0;
  let labelled = 0;
  const cells = new Map<string, { decision: string; path: string; n: number; correct: number }>();
  const mistakes: { request_id: string; kind: MistakeKind; expected: string; got: string; path: string }[] = [];
  const unlabelled: { request_id: string; got: string; path: string }[] = [];
  for (const r of results) {
    const label = labels.get(r.request_id);
    const a = r.analysis;
    if (!label) {
      unlabelled.push({ request_id: r.request_id, got: a ? key(a.proposal) : "error", path: a?.path ?? "-" });
      continue;
    }
    labelled++;
    if (!a) {
      mistakes.push({ request_id: r.request_id, kind: "error", expected: key(label), got: `error: ${r.error?.slice(0, 120)}`, path: "-" });
      continue;
    }
    const ok = key(a.proposal) === key(label);
    const cellKey = `${a.proposal.decision}|${a.path}`;
    const cell = cells.get(cellKey) ?? { decision: a.proposal.decision, path: a.path, n: 0, correct: 0 };
    cell.n++;
    if (ok) {
      cell.correct++;
      correct++;
    } else {
      mistakes.push({ request_id: r.request_id, kind: classify(label, a.proposal), expected: key(label), got: key(a.proposal), path: a.path });
    }
    cells.set(cellKey, cell);
  }
  mistakes.sort((a, b) => COST[b.kind] - COST[a.kind]);
  return {
    labelled,
    correct,
    cost: mistakes.reduce((s, m) => s + COST[m.kind], 0),
    cells: [...cells.values()].sort((a, b) => a.decision.localeCompare(b.decision) || a.path.localeCompare(b.path)),
    mistakes,
    unlabelled,
  };
}

export interface RunFile {
  correct: number;
  cost: number;
  mistakes: { request_id: string }[];
  results: { request_id: string; analysis?: Analysis; error?: string }[];
}

/** Request-level diff of two runs: regressions on labelled requests fail the comparison. */
export function compareRuns(before: RunFile, after: RunFile) {
  const decided = (r: RunFile) => new Map(r.results.map((x) => [x.request_id, x.analysis ? key(x.analysis.proposal) : "error"]));
  const wrong = (r: RunFile) => new Set(r.mistakes.map((m) => m.request_id));
  const [b, a, wb, wa] = [decided(before), decided(after), wrong(before), wrong(after)];
  const labelled = new Set([...before.mistakes, ...after.mistakes].map((m) => m.request_id));
  const regressions: { request_id: string; before: string; after: string }[] = [];
  const fixed: typeof regressions = [];
  const changedUnlabelled: typeof regressions = [];
  for (const [id, after] of a) {
    const prev = b.get(id) ?? "absent";
    if (!wb.has(id) && wa.has(id)) regressions.push({ request_id: id, before: prev, after });
    else if (wb.has(id) && !wa.has(id)) fixed.push({ request_id: id, before: prev, after });
    else if (prev !== after && !labelled.has(id)) changedUnlabelled.push({ request_id: id, before: prev, after });
  }
  return { regressions, fixed, changedUnlabelled };
}
