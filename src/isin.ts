/**
 * ISINs in free text: clients write them in lowercase, with spaces or punctuation around them.
 * Contract and client numbers look like ISINs too: they are dropped by the words just before them.
 */

export interface IsinMention {
  /** Canonical form: 12 uppercase characters, no spaces. */
  isin: string;
  /** As written in the message, for the reviewer. */
  raw: string;
  valid: boolean;
}

// Country code, two digits, then 7 alphanumerics and a check digit, with an optional single space, dot or dash in
// between ("FR00 7266 9924", "FR00-7266-9924").
// Requiring the two digits keeps words like "ISIN LU25..." from being read as an ISIN starting at "IS".
const ISIN_LIKE = /(?<![A-Za-z0-9])([A-Za-z]{2})[ .-]?(\d(?:[ .-]?\d)(?:[ .-]?[A-Za-z0-9]){7}[ .-]?\d)(?![A-Za-z0-9])(?![ .-]\d{3})/g;
// The label must sit right before the number: "contrat n° X", "numéro de contrat : X", "client number: X".
// "Mon n° d'adhérent est X" too. "My ISIN number is X" or "sur mon compte PEA : X" stay fund ISINs.
// A bare "dans mon contrat X" is a fund ISIN: the label needs a number word, a colon or "est".
const NOT_A_FUND =
  /(?:contrat|contract|adh[ée]rent|police|policy|client|account)\s*(?:(?:n°|no\.?|num[ée]ro|number|#)\s*(?:est|is)?\s*:?|(?:est|is)\s*:?|:)\s*$/i;

export function isValidIsin(isin: string): boolean {
  if (!/^[A-Z]{2}[A-Z0-9]{9}[0-9]$/.test(isin)) return false;
  const digits = [...isin].map((c) => (/[A-Z]/.test(c) ? String(c.charCodeAt(0) - 55) : c)).join("");
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    let d = Number(digits[digits.length - 1 - i]);
    if (i % 2 === 1) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
  }
  return sum % 10 === 0;
}

// French phone numbers ("au 06 12 34 56 78") would otherwise read as ISINs ("AU0612345678").
// Phones are written in pairs ("06 12 34 56 78") or in one run ("0612345678"); spaced ISINs come in fours ("LU 0646 7400 59").
const PHONE = /(?<![A-Za-z0-9.-])(?:\+33\s?|0)[1-9](?:(?:[\s.-]\d{2}){4}|\d{8})(?!\d)/g;

export function extractIsins(message: string): { funds: IsinMention[]; ignored: IsinMention[] } {
  const funds = new Map<string, IsinMention>();
  const ignored: IsinMention[] = [];
  const text = message.replace(PHONE, (p) => "#".repeat(p.length));
  for (const m of text.matchAll(ISIN_LIKE)) {
    const isin = `${m[1]}${m[2]}`.replace(/[ .-]/g, "").toUpperCase();
    const mention = { isin, raw: m[0], valid: isValidIsin(isin) };
    const before = text.slice(Math.max(0, (m.index ?? 0) - 40), m.index);
    if (NOT_A_FUND.test(before)) ignored.push(mention);
    else if (!funds.has(isin)) funds.set(isin, mention);
  }
  return { funds: [...funds.values()], ignored };
}
