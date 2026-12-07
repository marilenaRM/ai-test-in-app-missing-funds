import { describe, expect, it } from "vitest";
import { clientReply } from "../src/replies.js";

describe("clientReply", () => {
  it("answers in the client's language with their first name", () => {
    expect(clientReply({ kind: "add", name: "Fund A", isin: "FR0072669924" }, "en", "Pauline")).toMatch(
      /^Hello Pauline,[\s\S]*FR0072669924\) is now available/,
    );
    expect(clientReply({ kind: "map", name: "Fund A", isin: "FR0072669924" }, "fr", "Hugo")).toMatch(/^Bonjour Hugo,[\s\S]*déjà disponible/);
  });

  it("suggests a manual asset on every reject, in the policy's words", () => {
    const fr = [
      clientReply({ kind: "reject_not_found", isin: "FR0043956749" }, "fr", "A"),
      clientReply({ kind: "reject_liquidated", name: "F", date: "2024-03-12" }, "fr", "A"),
      clientReply({ kind: "reject_unsupported", name: "F", assetType: "structured_product" }, "fr", "A"),
    ];
    for (const r of fr) expect(r).toContain("Vous pouvez le suivre en l'ajoutant comme actif manuel.");
    expect(fr[1]).toContain("12 mars 2024");
    expect(fr[2]).toContain("produit structuré");
    expect(clientReply({ kind: "reject_liquidated", name: "F", date: "2024-03-12" }, "en", "A")).toContain("12 March 2024");
  });

  it("asks one precise question per reason", () => {
    const ask = (reason: string, path: string, detail: Record<string, unknown> = {}) => clientReply({ kind: "ask", reason, path, detail }, "fr", "A");
    expect(ask("invalid_isin", "isin_invalid", { isin: "IE01BM7LVT36" })).toMatch(/IE01BM7LVT36.*ne semble pas valide/);
    expect(ask("conflicting_information", "isin_name_conflict", { isin: "FR0087659076", name: "Védrine Santé Innovation", isinUnknown: true })).toMatch(
      /Nous ne trouvons pas l'ISIN FR0087659076.*correspond à Védrine Santé Innovation/,
    );
    expect(ask("conflicting_information", "isin_name_conflict", { isin: "FR0067274326", isinName: "Helios A EUR Acc", statedClass: {} })).toMatch(
      /correspond à Helios A EUR Acc, qui n'est pas la part indiquée/,
    );
    expect(ask("conflicting_information", "isin_name_conflict", { isin: "FR0067274326", isinName: "Helios A EUR Acc", name: "Pléiade" })).toMatch(
      /correspond à Helios A EUR Acc, alors que le nom .* désigne un autre fonds \(Pléiade\)/,
    );
    expect(ask("ambiguous", "share_class_ambiguous", { name: "Saphir", classes: ["A EUR Acc", "I EUR Acc"] })).toMatch(
      /Nous connaissons Saphir dans ces parts : A EUR Acc, I EUR Acc\. Laquelle détenez-vous/,
    );
    expect(ask("ambiguous", "several_funds")).toMatch(/une demande par fonds/);
    expect(ask("not_identified", "name_unknown", { name: "Garance" })).toMatch(/« Garance »/);
    expect(clientReply({ kind: "ask_which_fund" }, "en", "A")).toMatch(/name of the fund/);
  });
});
