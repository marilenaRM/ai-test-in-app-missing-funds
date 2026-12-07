import { describe, expect, it } from "vitest";
import { redactForModel } from "../src/redact.js";

describe("redactForModel", () => {
  it("masks the client's first name, emails, phones and IBANs", () => {
    const out = redactForModel("Cordialement, Émilie. émilie@mail.fr, 06 12 34 56 78, IBAN FR76 3000 6000 0112 3456 7890 189", "Émilie");
    expect(out).toBe("Cordialement, [name]. [email], [phone], IBAN [iban]");
  });
  it("keeps ISINs, spaced or not, and contract numbers", () => {
    const m = "FR00 7266 9924, LU0513908839 (contrat n° LU2024445020) Saphir Global Tech";
    expect(redactForModel(m, "Léa")).toBe(m);
  });
  it("keeps the share-class words after an ISIN (an IBAN-looking run must not swallow them)", () => {
    expect(redactForModel("Saphir Global Tech FR0010135103 PART I", "Léa")).toBe("Saphir Global Tech FR0010135103 PART I");
    expect(redactForModel("FR0010135103 CAPI svp", "Léa")).toBe("FR0010135103 CAPI svp");
    expect(redactForModel("FR00 7266 9924 PART I", "Léa")).toBe("FR00 7266 9924 PART I");
  });
  it("does not mask a name inside another word", () => {
    expect(redactForModel("Théodore", "Théo")).toBe("Théodore");
  });
});
