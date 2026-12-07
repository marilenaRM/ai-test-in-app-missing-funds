// Fuzzy name search, deliberately simple: token overlap with prefix matching.
// Scores are between 0 and 1 and only meant to rank candidates, not to decide.

const STOPWORDS = new Set(["le", "la", "les", "l", "de", "du", "des", "d", "et", "fonds", "fund", "the", "of", "sicav", "fcp"]);

export function normalize(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function tokens(value: string): string[] {
  return normalize(value)
    .split(" ")
    .filter((token) => token.length > 0 && !STOPWORDS.has(token));
}

function tokenMatches(queryToken: string, nameToken: string): boolean {
  if (queryToken === nameToken) return true;
  return queryToken.length >= 3 && nameToken.startsWith(queryToken);
}

export function nameScore(query: string, name: string): number {
  const queryTokens = tokens(query);
  const nameTokens = tokens(name);
  if (queryTokens.length === 0 || nameTokens.length === 0) return 0;
  const matchedQuery = queryTokens.filter((q) => nameTokens.some((n) => tokenMatches(q, n))).length;
  const matchedName = nameTokens.filter((n) => queryTokens.some((q) => tokenMatches(q, n))).length;
  const coverage = matchedQuery / queryTokens.length;
  const precision = matchedName / nameTokens.length;
  return Math.round((0.7 * coverage + 0.3 * precision) * 100) / 100;
}
