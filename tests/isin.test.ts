import { describe, expect, it } from "vitest";
import { extractIsins, isValidIsin } from "../src/isin.js";

describe("isValidIsin", () => {
  it("accepts valid ISINs", () => {
    for (const i of ["FR0072669924", "IE00B3Y0SV13", "LU0513908839", "US0378331005"]) expect(isValidIsin(i)).toBe(true);
  });
  it("rejects a wrong check digit or a one-character typo", () => {
    expect(isValidIsin("FR0072669925")).toBe(false);
    expect(isValidIsin("IE01BM7LVT36")).toBe(false);
  });
});

describe("extractIsins", () => {
  const isins = (m: string) => extractIsins(m).funds.map((f) => f.isin);
  it("reads lowercase, spaced and parenthesised ISINs", () => {
    expect(isins("souscrire FR00 7266 9924 il y a")).toEqual(["FR0072669924"]);
    expect(isins("de FR 0073508816 (Védrine)")).toEqual(["FR0073508816"]);
    expect(isins("Tech (lu1759676973). Est-ce")).toEqual(["LU1759676973"]);
  });
  it("reads ISINs with dots or dashes inside (stress set S1)", () => {
    expect(isins("le fonds FR00-7266-9924 dans mon PEA")).toEqual(["FR0072669924"]);
    expect(isins("LU.0646.7400.59")).toEqual(["LU0646740059"]);
  });
  it("ignores a membership number introduced by a verb (stress set S3)", () => {
    expect(extractIsins("Mon n° d'adhérent est FR2019714912 et je détiens IE00B3Y0SV13").funds.map((f) => f.isin)).toEqual(["IE00B3Y0SV13"]);
  });
  it("does not read the word ISIN as the start of one", () => {
    expect(isins("Norvane Actions Europe, ISIN LU2500201145 il y a")).toEqual(["LU2500201145"]);
  });
  it("ignores contract and client numbers", () => {
    const r = extractIsins("Il s'agit de LU0513908839 (saphir). (mon numéro de contrat : LU2024445020) et (contrat n° LU2024945007)");
    expect(r.funds.map((f) => f.isin)).toEqual(["LU0513908839"]);
    expect(r.ignored.map((f) => f.isin)).toEqual(["LU2024445020", "LU2024945007"]);
  });
  it("keeps an ISIN when a label word is not right before it", () => {
    expect(isins("My ISIN number is LU0513908839")).toEqual(["LU0513908839"]);
    expect(isins("sur mon compte PEA : LU0513908839")).toEqual(["LU0513908839"]);
  });
  it("does not read a phone number or the start of an IBAN as an ISIN", () => {
    expect(isins("Saphir part A, rappelez-moi au 06 12 34 56 78")).toEqual([]);
    expect(isins("IBAN FR76 3000 6000 0112 3456 7890 189")).toEqual([]);
    expect(isins("Pouvez-vous ajouter LU 0646 7400 59 ?")).toEqual(["LU0646740059"]);
  });
  it("keeps an ISIN that follows the word contrat without a number label", () => {
    expect(isins("J'ai dans mon contrat FR0072669924 un fonds")).toEqual(["FR0072669924"]);
    expect(isins("in my account: LU0513908839")).toEqual([]);
  });
  it("keeps two distinct fund ISINs", () => {
    expect(isins("FR0072669924 et LU0513908839")).toHaveLength(2);
  });
});
