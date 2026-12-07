// Fake RefData: Acme's market reference data. Read-only, rate limited, and a bit unreliable.

import { readFileSync } from "node:fs";
import { HttpError, type Context, type Route, type ServiceOptions } from "./http.ts";
import { hasIsinShape } from "./isin.ts";
import { createRandom } from "./random.ts";
import { nameScore } from "./search.ts";
import type { RefDataInstrument } from "./types.ts";
import { refdataConsoleRoutes } from "./ui/refdata-pages.ts";

export type RefDataConfig = {
  apiKey: string;
  logDir: string;
  openapiPath: string;
  // When false, no rate limit, latency or failures. Used by the sandbox's own tests.
  chaos: boolean;
  chaosSeed: string;
  // Where the Acme console is, for links from this console.
  acmeConsoleUrl: string;
};

const BUCKET_CAPACITY = 5;
const REFILL_PER_SECOND = 3;
const FAILURE_RATE = 0.06;
const SLOW_RATE = 0.03;

function summary(instrument: RefDataInstrument) {
  return {
    id: instrument.id,
    isin: instrument.isin,
    name: instrument.name,
    share_class: instrument.share_class,
    asset_type: instrument.asset_type,
    status: instrument.status,
  };
}

export function refdataService(instruments: RefDataInstrument[], config: RefDataConfig): ServiceOptions {
  const byId = new Map(instruments.map((instrument) => [instrument.id, instrument]));
  const random = createRandom(config.chaosSeed);
  let tokens = BUCKET_CAPACITY;
  let lastRefill = Date.now();

  const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

  const takeToken = () => {
    const now = Date.now();
    tokens = Math.min(BUCKET_CAPACITY, tokens + ((now - lastRefill) / 1000) * REFILL_PER_SECOND);
    lastRefill = now;
    if (tokens < 1) {
      throw new HttpError(429, "rate_limited", `Rate limit is ${REFILL_PER_SECOND} requests per second (burst ${BUCKET_CAPACITY})`, undefined, {
        "retry-after": "1",
      });
    }
    tokens -= 1;
  };

  const routes: Route[] = [
    { method: "GET", pattern: "/health", handler: () => ({ status: 200, body: { status: "ok" } }) },
    {
      method: "GET",
      pattern: "/openapi.yaml",
      handler: () => ({ status: 200, text: readFileSync(config.openapiPath, "utf8"), headers: { "content-type": "application/yaml" } }),
    },
    {
      method: "GET",
      pattern: "/v1/instruments",
      handler: (ctx) => {
        const isin = ctx.query.get("isin");
        if (isin === null) throw new HttpError(400, "missing_isin", "Query parameter isin is required. Use /v1/instruments/search to search by name.");
        if (!hasIsinShape(isin)) {
          throw new HttpError(400, "invalid_isin_format", "isin must be 12 characters: 2 uppercase letters, 9 uppercase letters or digits, 1 digit");
        }
        return { status: 200, body: { data: instruments.filter((instrument) => instrument.isin === isin) } };
      },
    },
    {
      method: "GET",
      pattern: "/v1/instruments/search",
      handler: (ctx) => {
        const q = ctx.query.get("q")?.trim() ?? "";
        if (q.length < 2) throw new HttpError(400, "invalid_query", "Query parameter q must be at least 2 characters");
        const rawLimit = ctx.query.get("limit");
        const limit = rawLimit === null ? 5 : Number(rawLimit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 10) throw new HttpError(400, "invalid_limit", "limit must be an integer between 1 and 10");
        const results = instruments
          .map((instrument) => ({ ...summary(instrument), score: nameScore(q, instrument.name) }))
          .filter((result) => result.score >= 0.3)
          .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
          .slice(0, limit);
        return { status: 200, body: { data: results } };
      },
    },
    {
      method: "GET",
      pattern: "/v1/instruments/:id",
      handler: (ctx) => {
        const instrument = byId.get(ctx.params.id);
        if (!instrument) throw new HttpError(404, "instrument_not_found", `No instrument with id ${ctx.params.id}`);
        return { status: 200, body: instrument };
      },
    },
    {
      method: "GET",
      pattern: "/v1/fund-families/:id/share-classes",
      handler: (ctx) => {
        const shareClasses = instruments.filter((instrument) => instrument.fund_family_id === ctx.params.id);
        if (shareClasses.length === 0) throw new HttpError(404, "fund_family_not_found", `No fund family with id ${ctx.params.id}`);
        return { status: 200, body: { data: shareClasses.map(summary) } };
      },
    },
    ...refdataConsoleRoutes(instruments, config.acmeConsoleUrl),
  ];

  return {
    name: "refdata",
    routes,
    logDir: config.logDir,
    authenticate: (ctx: Context) => {
      const key = ctx.headers["x-api-key"];
      if (typeof key !== "string" || key.length === 0) throw new HttpError(401, "missing_api_key", "Send your key in the X-API-Key header");
      if (key !== config.apiKey) throw new HttpError(401, "invalid_api_key", "X-API-Key is not valid");
      ctx.caller = "refdata-key";
    },
    beforeHandler: async (ctx: Context) => {
      if (!config.chaos) return;
      takeToken();
      await sleep(random.chance(SLOW_RATE) ? 2500 : random.int(20, 150));
      if (random.chance(FAILURE_RATE)) {
        throw new HttpError(500, "upstream_unavailable", "RefData is temporarily unavailable, try again");
      }
    },
  };
}
