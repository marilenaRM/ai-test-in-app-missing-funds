import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import type { AcmeRequest, Proposal } from "../src/apis.js";
import { type ReviewPort, reviewHandler } from "../src/review-server.js";

const request: AcmeRequest = {
  id: "req_1",
  created_at: "2026-10-12T06:12:00.000Z",
  channel: "chat",
  client: { id: "cli_1", first_name: "Pauline" },
  message: "<script>alert(1)</script> FR0072669924",
  status: "pending_review",
  pending_proposal_id: "prop_1",
};
const proposal: Proposal = {
  id: "prop_1",
  request_id: "req_1",
  status: "pending",
  decision: "add",
  refdata_instrument_id: "t_1",
  rationale: "Identified by ISIN",
  client_reply: "Bonjour Pauline",
  evidence: {
    path: "name",
    flags: [],
    refdata: { id: "t_1", isin: "FR0072669924", name: "Fund", asset_type: "fund", status: "active", share_class: "A EUR Acc" },
  },
  created_at: "now",
};

let server: Server | undefined;
afterEach(() => server?.close());

async function start(inCatalog = false) {
  const calls: string[] = [];
  const acme: ReviewPort = {
    proposals: async (q?: { status?: string }) =>
      q?.status === "approved"
        ? [
            {
              ...proposal,
              id: "prop_9",
              decision: "map",
              status: "approved",
              reviewed_at: "2026-10-13T10:00:00Z",
              review_note: "Approved automatically by the job",
            } as Proposal,
          ]
        : [
            {
              ...proposal,
              id: "prop_2",
              decision: "ask_client",
              created_at: "a",
              evidence: { path: "isin_name_conflict", flags: [], refdata: "No RefData instrument for FR0043956749" },
            } as Proposal,
            { ...proposal, evidence: { ...proposal.evidence, earlier_requests: ["req_0: Other Fund (LU0646740059)"] } },
          ],
    request: async () => request,
    catalogByIsin: async () => (inCatalog ? { id: "cat_9", isin: "FR0072669924", name: "Fund", refdata_instrument_id: "t_1" } : undefined),
    approve: async (id) => {
      calls.push(`approve ${id}`);
      return {};
    },
    reject: async (id) => {
      calls.push(`reject ${id}`);
      return {};
    },
  };
  server = createServer(reviewHandler(acme, "secret"));
  await new Promise<void>((r) => server?.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, calls };
}
const post = (url: string, form: Record<string, string>) => fetch(url, { method: "POST", body: new URLSearchParams(form), redirect: "manual" });

describe("review screen", () => {
  it("shows what the reviewer needs, and escapes the client's text", async () => {
    const { base } = await start();
    const html = await (await fetch(base)).text();
    expect(html).toContain("2 proposal(s) waiting for a person");
    // Costliest first: the add (prop_1) before the question (prop_2), although the question is older.
    expect(html.indexOf('id="prop_1"')).toBeLessThan(html.indexOf('id="prop_2"'));
    expect(html).toContain("Approved automatically (last 1)");
    expect(html).toContain("prop_9");
    expect(html).toContain('class="card d-add"');
    expect(html).toContain('<span class="c-add">1 add</span>');
    expect(html).toContain("add via name is not approved automatically");
    expect(html).toContain("Bonjour Pauline");
    expect(html).toContain("&lt;script&gt;");
    expect(html).not.toContain("<script>alert");
    // Searches that found nothing are shown, not left out.
    expect(html).toContain("No RefData instrument for FR0043956749");
    expect(html).toContain("req_0: Other Fund (LU0646740059)");
  });

  it("lists a request a person rejected and the job left alone, so someone answers it by hand", async () => {
    const rejected = { ...proposal, id: "prop_5", status: "rejected", decision: "ask_client", reason_code: "ambiguous", review_note: "wording" } as Proposal;
    const auto = { ...rejected, id: "prop_6", request_id: "req_2", review_note: "Rejected automatically: already_in_catalog" } as Proposal;
    const acme: ReviewPort = {
      proposals: async (q?: { status?: string }) => (q?.status === "rejected" ? [rejected, auto] : []),
      request: async (id: string) => ({ ...request, id, status: "open", pending_proposal_id: null }),
      catalogByIsin: async () => undefined,
      approve: async () => ({}),
      reject: async () => ({}),
    };
    server = createServer(reviewHandler(acme, "secret"));
    await new Promise<void>((r) => server?.listen(0, "127.0.0.1", r));
    const html = await (await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}`)).text();
    expect(html).toContain("Rejected, and nothing changed (1)");
    expect(html).toContain("wording");
    expect(html).not.toContain("req_2");
  });

  it("warns when an add went stale because the fund is now in the catalogue", async () => {
    const { base } = await start(true);
    expect(await (await fetch(base)).text()).toContain("Added to the catalogue since this proposal (cat_9)");
  });

  it("refuses another host or origin, and cannot be framed", async () => {
    const { base, calls } = await start();
    const page = await fetch(base);
    expect(page.headers.get("x-frame-options")).toBe("DENY");
    const foreign = await fetch(`${base}/proposals/prop_1/approve`, {
      method: "POST",
      body: new URLSearchParams({ csrf: "secret" }),
      headers: { origin: "http://evil.example" },
      redirect: "manual",
    });
    expect(foreign.status).toBe(403);
    expect(calls).toEqual([]);
  });

  it("approves only from its own forms (CSRF token)", async () => {
    const { base, calls } = await start();
    expect((await post(`${base}/proposals/prop_1/approve`, { note: "x" })).status).toBe(403);
    expect(calls).toEqual([]);
    const ok = await post(`${base}/proposals/prop_1/approve`, { note: "x", csrf: "secret" });
    expect(ok.status).toBe(303);
    expect(calls).toEqual(["approve prop_1"]);
  });
});
