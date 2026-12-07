import { describe, expect, it } from "vitest";
import { HttpClient, HttpError } from "../src/http.js";

function fakeFetch(responses: { status: number; body?: unknown; headers?: Record<string, string> }[]) {
  const seen: { url: string; headers: Record<string, string> }[] = [];
  const impl = (async (url: URL, init: RequestInit) => {
    seen.push({ url: String(url), headers: init.headers as Record<string, string> });
    const r = responses.shift() ?? { status: 200, body: {} };
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status, headers: r.headers });
  }) as unknown as typeof fetch;
  return { impl, seen };
}
const client = (impl: typeof fetch) => new HttpClient({ baseUrl: "http://x", backoffMs: 0, maxRetries: 3, fetchImpl: impl });

describe("HttpClient", () => {
  it("retries a 500 and a 429, then returns the data", async () => {
    const { impl, seen } = fakeFetch([{ status: 500 }, { status: 429, headers: { "retry-after": "0" } }, { status: 200, body: { data: [1] } }]);
    expect(await client(impl).get("/v1/x")).toEqual({ data: [1] });
    expect(seen).toHaveLength(3);
  });

  it("waits as long as Retry-After says", async () => {
    const { impl } = fakeFetch([{ status: 429, headers: { "retry-after": "1" } }, { status: 200 }]);
    const t = Date.now();
    await client(impl).get("/v1/x");
    expect(Date.now() - t).toBeGreaterThanOrEqual(900);
  });

  it("never retries a 4xx: that is our bug, not a transient failure", async () => {
    const { impl, seen } = fakeFetch([{ status: 422, body: { error: { code: "invalid" } } }]);
    await expect(client(impl).post("/v1/x", { body: {} })).rejects.toBeInstanceOf(HttpError);
    expect(seen).toHaveLength(1);
  });

  it("gives up after the retry budget", async () => {
    const { impl, seen } = fakeFetch([{ status: 500 }, { status: 500 }, { status: 500 }, { status: 500 }, { status: 500 }]);
    await expect(client(impl).get("/v1/x")).rejects.toMatchObject({ status: 500 });
    expect(seen).toHaveLength(4);
  });

  it("sends the same Idempotency-Key on every retry of a POST", async () => {
    const { impl, seen } = fakeFetch([{ status: 500 }, { status: 201 }]);
    await client(impl).post("/v1/requests/r/proposals", { body: {}, idempotencyKey: "k1" });
    expect(seen.map((s) => s.headers["idempotency-key"])).toEqual(["k1", "k1"]);
  });
});
