import type { Proposal } from "./apis.js";

/**
 * Which proposals the job approves on its own (ADR 0002). One evidence bar for every decision, checked by
 * tests/autoapprove-evidence.test.ts. Today only `map` and `reject` on the `isin` path run alone (valid ISIN known to
 * RefData; a name in the message can only turn it into a question). `add` on that path is in shadow (ADR 0016): a wrong
 * add reaches every client, so it waits for agreements on real traffic (SHADOW_ONLY, ADR 0018).
 *
 * No question to the client runs alone (ADR 0012): a question reaches the client, and no question path has the evidence
 * yet. `invalid_isin` is in shadow mode to build it.
 *
 * Everything else waits for a person: name-only identification (fuzzy, and a wrong add or map is the costliest
 * mistake), reject not_found (rests on RefData *not* knowing an ISIN), duplicates (1 labelled ISIN example: too few),
 * any flagged message, any re-proposal after a person rejected one.
 *
 * Each pair has a mode (ADR 0013). `on`: the job approves on its own. `shadow`: the job approves nothing, tells the
 * person it would have, and `npm run shadow:report` counts how often the person agreed, from `since` on; a shadow pair
 * needs no evidence, since it does nothing alone. Fixing a pair's rule means moving `since` to that day: the count starts
 * again. AUTO_APPROVE=shadow puts every pair in shadow at once, AUTO_APPROVE=off stops everything.
 *
 * What an `on` pair needs (ADR 0018): SHADOW_TARGET agreements and no disagreement in the committed shadow tally; or
 * MIN_EXAMPLES labelled examples on its path, all correct, and, on the `isin` path, CONFLICT_TARGET written conflicts with
 * none missed. The labels alone are weak evidence (3 to 6 examples still allow an error rate of 50 to 100%, rule of
 * three): they check that the decision after the identification is wired right. The step that can go wrong on the `isin`
 * path, reading a name or a class that contradicts the ISIN, is what the conflict set measures.
 */
export const MIN_EXAMPLES = 3;
/** Agreements a pair needs in shadow mode before it may run alone: 3/60 = 5% upper bound on the error rate. */
export const SHADOW_TARGET = 60;
/** Conflicts the conflict set must hold, none missed, for a pair on the `isin` path: 3/60 = 5% upper bound on misses. */
export const CONFLICT_TARGET = 60;
/** Pairs that written messages cannot switch on, only agreements on real traffic: a wrong add reaches every client. */
export const SHADOW_ONLY: ReadonlyArray<Pick<Rule, "decision" | "path">> = [{ decision: "add", path: "isin" }];

export const AUTO_REJECT_PREFIX = "Rejected automatically";
export const AUTO_APPROVE_PREFIX = "Approved automatically";

export interface Rule {
  decision: Proposal["decision"];
  path: string;
  mode: "on" | "shadow";
  /** Proposals created from this day on count in the shadow tally: move it when the pair's rule changes. */
  since: string;
}

export const AUTO_APPROVE: ReadonlyArray<Rule> = [
  { decision: "map", path: "isin", mode: "on", since: "2026-12-01" },
  // Shadow until SHADOW_TARGET agreements on real traffic: the costliest mistake does not rest on written messages (ADR 0018).
  { decision: "add", path: "isin", mode: "shadow", since: "2026-12-03" },
  { decision: "reject", path: "isin", mode: "on", since: "2026-12-01" },
  // Plain arithmetic and policy rule 2, but 2 labelled examples: first candidate among the questions (README).
  { decision: "ask_client", path: "isin_invalid", mode: "shadow", since: "2026-12-02" },
];

type Ev = { path?: string; flags?: string[]; previous_rejections?: { note: string | null }[] };

/** The rule the job would apply on its own to this proposal, or why it never would. */
function ruleFor(p: Pick<Proposal, "decision" | "evidence">): Rule | string {
  const ev = (p.evidence ?? {}) as Ev;
  if (ev.flags?.length) return `flagged: ${ev.flags.join(", ")}`;
  // The job's own rejections (an approval that failed on a conflict) do not count: a person did not disagree.
  if (ev.previous_rejections?.some((r) => !r.note?.startsWith(AUTO_REJECT_PREFIX))) return "a reviewer rejected an earlier proposal for this request";
  return (
    AUTO_APPROVE.find((r) => r.decision === p.decision && r.path === ev.path) ?? `${p.decision} via ${ev.path ?? "unknown path"} is not approved automatically`
  );
}

/** Why a proposal waits for a person, or null when the job may approve it. `shadow` puts every pair in shadow mode. */
export function needsPerson(p: Pick<Proposal, "decision" | "evidence">, shadow = false): string | null {
  const rule = ruleFor(p);
  if (typeof rule === "string") return rule;
  if (rule.mode === "on" && !shadow) return null;
  return `shadow: the job would approve ${rule.decision} via ${rule.path} on its own; your decision is counted for that path`;
}

export interface ShadowCount {
  decision: Proposal["decision"];
  path: string;
  since: string;
  agreed: number;
  disagreed: { proposal: string; note: string | null }[];
}

/**
 * For each pair on the list, how often a person agreed with what the job would have done, on proposals created since the
 * pair's `since`. Only proposals a person reviewed count: approved means agreed, rejected means disagreed (reviewers
 * cannot edit a proposal).
 */
export function shadowTally(reviewed: Proposal[]): ShadowCount[] {
  const tally = AUTO_APPROVE.map((r) => ({ decision: r.decision, path: r.path, since: r.since, agreed: 0, disagreed: [] as ShadowCount["disagreed"] }));
  for (const p of reviewed) {
    if (p.review_note?.startsWith(AUTO_APPROVE_PREFIX) || p.review_note?.startsWith(AUTO_REJECT_PREFIX)) continue;
    const rule = ruleFor(p);
    if (typeof rule === "string" || p.created_at < rule.since) continue;
    const count = tally.find((t) => t.decision === rule.decision && t.path === rule.path);
    if (!count) continue;
    if (p.status === "approved") count.agreed++;
    else if (p.status === "rejected") count.disagreed.push({ proposal: p.id, note: p.review_note ?? null });
  }
  return tally;
}
