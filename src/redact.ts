/**
 * Data minimisation before the model (ADR 0008): the model needs the fund, not the person.
 * The client's first name (we know it from the request), emails, phone numbers and IBANs are masked.
 * ISINs and contract numbers stay: the model needs them to count the funds, and they are not about the person.
 */
import { extractIsins } from "./isin.js";

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const PATTERNS: [RegExp, string][] = [
  [/sk-ant-[\w-]+/g, "[key]"],
  [/[\p{L}\d._+-]+@[\w-]+(?:\.[\w-]+)+/gu, "[email]"],
  // An IBAN has at least 3 groups of 4 after the country and check digits: an ISIN (12 characters) never does.
  [/\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){3,7}(?: ?[A-Z0-9]{1,3})?\b/g, "[iban]"],
  [/(?:\+33|\b0)\s?[1-9](?:[\s.-]?\d{2}){4}\b/g, "[phone]"],
];

export function redactForModel(message: string, firstName?: string): string {
  // ISINs are set aside first: "FR0010135103 PART I" looks like the start of an IBAN, and masking it would hide the
  // share class from the model (and let a wrong-class map through).
  const kept: string[] = [];
  let out = message;
  const { funds, ignored } = extractIsins(message);
  for (const { raw } of [...funds, ...ignored]) out = out.split(raw).join(`⟦ISIN${kept.push(raw) - 1}⟧`);
  out = PATTERNS.reduce((acc, [re, by]) => acc.replace(re, by), out);
  if (firstName && firstName.length > 1) out = out.replace(new RegExp(`(?<![\\p{L}])${escapeRe(firstName)}(?![\\p{L}])`, "giu"), "[name]");
  return out.replace(/⟦ISIN(\d+)⟧/g, (_, i: string) => kept[Number(i)] ?? "");
}
