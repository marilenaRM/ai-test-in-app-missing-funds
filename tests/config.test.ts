import { describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("defaults to the sandbox on localhost", () => {
    expect(loadConfig({}).ACME_URL).toBe("http://localhost:4001");
  });
  it("refuses plain HTTP outside this machine", () => {
    expect(() => loadConfig({ ACME_URL: "http://acme.example.com" })).toThrow(/https/);
    expect(loadConfig({ ACME_URL: "https://acme.example.com" }).ACME_URL).toBe("https://acme.example.com");
  });
  it("refuses to run with TLS verification disabled", () => {
    expect(() => loadConfig({ NODE_TLS_REJECT_UNAUTHORIZED: "0" })).toThrow(/TLS/);
  });
  it("only knows on, shadow and off for auto-approval", () => {
    expect(loadConfig({ AUTO_APPROVE: "shadow" }).AUTO_APPROVE).toBe("shadow");
    expect(() => loadConfig({ AUTO_APPROVE: "maybe" })).toThrow(/AUTO_APPROVE/);
  });
});
