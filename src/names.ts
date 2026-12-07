import type { InstrumentSummary } from "./apis.js";

/** Name matching for messages without an ISIN. Plain code, so every match can be explained to a reviewer. */

export const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9&]+/g, " ")
    .trim();

const tokens = (s: string) => normalize(s).split(" ").filter(Boolean);

export function levenshtein(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0] as number;
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j] as number;
      prev[j] = Math.min((prev[j] as number) + 1, (prev[j - 1] as number) + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length] as number;
}

/** A typo is one edit on a word of 3+ letters, two on a word of 7+ ("dividenes", "Prudnt", "Sapir"). */
const close = (a: string, b: string) => a === b || (a.length >= 3 && b.length >= 3 && levenshtein(a, b) <= (Math.min(a.length, b.length) >= 7 ? 2 : 1));

/** Share of the client's words found in the fund name: a typo counts, "EM" counts for "Emerging Markets". */
function coverage(client: string[], fund: string[]): number {
  if (client.length === 0) return 0;
  const initials = fund.slice(0, -1).map((t, i) => `${t[0]}${fund[i + 1]?.[0] ?? ""}`);
  const hit = client.filter((c) => fund.some((f) => close(c, f)) || (c.length === 2 && initials.includes(c)));
  return hit.length / client.length;
}

/** How much of the client's name is found in this fund's name (0 to 1): to compare the ISIN's fund with the other candidates. */
export const nameCoverage = (clientName: string, fundBaseName: string) => coverage(tokens(clientName), tokens(fundBaseName));

export interface Family {
  /** Normalised name without the share class: the same for every class of a fund. */
  key: string;
  baseName: string;
  /** One instrument of the family, to fetch the others. */
  sampleId: string;
}

export const baseName = (i: { name: string; share_class: string | null }) =>
  i.share_class && i.name.endsWith(i.share_class) ? i.name.slice(0, -i.share_class.length).trim() : i.name;

export interface NameMatch {
  family?: Family;
  /** Every fund family the search returned, with how well the client's words matched it (for the reviewer). */
  candidates: { baseName: string; coverage: number; brand: boolean }[];
  ambiguous: boolean;
}

/**
 * Picks the one fund family the client's name designates, or none.
 * The brand (the fund's first word) must be in the client's name: "Norvane Actions Europe" is not "Védrine Actions Europe".
 * Then at least 3 in 4 of the client's words must be in the fund name, and one family must be ahead of the others.
 */
export function matchFamily(clientName: string, results: InstrumentSummary[]): NameMatch {
  const client = tokens(clientName);
  const byKey = new Map<string, Family>();
  for (const r of results) {
    const key = normalize(baseName(r));
    if (!byKey.has(key)) byKey.set(key, { key, baseName: baseName(r), sampleId: r.id });
  }
  const scored = [...byKey.values()].map((f) => {
    const fund = tokens(f.baseName);
    // Clients usually write the brand first, but not always ("mon ETF Euro Stoxx 50 Aster").
    const brand = fund[0] !== undefined && client.some((c) => close(c, fund[0] as string));
    return { f, coverage: coverage(client, fund), reverse: coverage(fund, client), brand };
  });
  const candidates = scored.map((s) => ({ baseName: s.f.baseName, coverage: Math.round(s.coverage * 100) / 100, brand: s.brand }));
  const ok = scored.filter((s) => s.brand && s.coverage >= 0.75).sort((a, b) => b.coverage - a.coverage || b.reverse - a.reverse);
  const [best, second] = ok;
  if (!best) return { candidates, ambiguous: false };
  if (second && second.coverage === best.coverage && second.reverse === best.reverse) return { candidates, ambiguous: true };
  return { family: best.f, candidates, ambiguous: false };
}

export interface ClassHints {
  letter: string | null;
  currency: string | null;
  distribution: "acc" | "dist" | null;
}

/** "A EUR Acc" -> letter A, EUR, acc. ETF classes ("Acc", "Dist") carry no letter or currency. */
export function parseShareClass(sc: string | null): ClassHints {
  const parts = (sc ?? "").split(/\s+/).filter(Boolean);
  return {
    letter: parts.find((p) => /^[A-Z]$/.test(p)) ?? null,
    currency: parts.find((p) => /^[A-Z]{3}$/.test(p)) ?? null,
    distribution: parts.some((p) => /^acc$/i.test(p)) ? "acc" : parts.some((p) => /^dist$/i.test(p)) ? "dist" : null,
  };
}

/** True when what the client said about the class contradicts this class. Unknown on either side is no contradiction. */
export function contradicts(hints: ClassHints, sc: string | null): boolean {
  const c = parseShareClass(sc);
  const differs = (h: string | null, v: string | null) => h !== null && v !== null && h.toUpperCase() !== v.toUpperCase();
  return differs(hints.letter, c.letter) || differs(hints.currency, c.currency) || differs(hints.distribution, c.distribution);
}

export const hasHints = (h: ClassHints) => h.letter !== null || h.currency !== null || h.distribution !== null;
