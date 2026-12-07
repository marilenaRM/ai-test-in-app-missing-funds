/**
 * Contract test: our clients and Zod schemas against the running sandbox (read-only calls).
 *   docker compose up -d && npm run test:e2e
 */
import { describe, expect, it } from "vitest";
import { Acme, RefData } from "../../src/apis.js";
import { loadConfig } from "../../src/config.js";

const cfg = loadConfig();
const acme = new Acme(cfg);
const refdata = new RefData(cfg);

describe("sandbox APIs", () => {
  it("pages through every request of the queue", async () => {
    const all = await acme.requests();
    expect(all.length).toBeGreaterThan(10);
    expect(new Set(all.map((r) => r.id)).size).toBe(all.length);
  });

  it("filters the catalogue by exact ISIN", async () => {
    const [first] = await acme.requests();
    expect(first).toBeDefined();
    const catalog = await acme.catalogByIsin("FR0000000000");
    expect(catalog).toBeUndefined();
  });

  it("reads RefData by ISIN, by name and by fund family, through the rate limit", async () => {
    const hits = await refdata.search("green bonds");
    expect(hits.length).toBeGreaterThan(0);
    const first = hits[0] as (typeof hits)[number];
    const byIsin = await refdata.byIsin(first.isin);
    expect(byIsin?.id).toBe(first.id);
    if (byIsin?.fund_family_id) expect((await refdata.shareClasses(byIsin.fund_family_id)).map((s) => s.id)).toContain(first.id);
    expect(await refdata.byIsin("FR0000000000")).toBeUndefined();
  });
});
