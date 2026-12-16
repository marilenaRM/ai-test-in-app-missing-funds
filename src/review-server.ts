/** The review screen's pages and actions, without the server (review.ts) so they can be tested. */
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Acme, Proposal } from "./apis.js";
import { AUTO_APPROVE_PREFIX, AUTO_REJECT_PREFIX, needsPerson } from "./autoapprove.js";
import { HttpError } from "./http.js";
import { log } from "./log.js";

export type ReviewPort = Pick<Acme, "proposals" | "request" | "catalogByIsin" | "approve" | "reject">;

const esc = (v: unknown) =>
  String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

type Ev = {
  path?: string;
  flags?: string[];
  warnings?: string[];
  isins_in_message?: { isin: string; raw: string; valid: boolean }[];
  numbers_ignored?: string[];
  read_from_message?: { fund_name: string | null; share_class: Record<string, string | null> };
  name_search?: { matched: string | null; candidates: { baseName: string; coverage: number; brand: boolean }[] };
  share_classes?: string[];
  refdata?:
    | {
        id: string;
        isin: string;
        name: string;
        asset_type: string;
        status: string;
        liquidation_date?: string | null;
        share_class: string | null;
        management_company?: string | null;
      }
    | string;
  earlier_requests?: string[] | string;
  catalog?: { id: string; name: string; isin: string } | string;
  previous_rejections?: { id: string; decision: string; note: string | null }[];
};

function fields(p: Proposal): string {
  const f = [
    p.refdata_instrument_id && `refdata_instrument_id: ${p.refdata_instrument_id}`,
    p.catalog_instrument_id && `catalog_instrument_id: ${p.catalog_instrument_id}`,
    p.duplicate_of && `duplicate_of: ${p.duplicate_of}`,
    p.reason_code && `reason_code: ${p.reason_code}`,
  ];
  return f.filter(Boolean).map(esc).join("<br>");
}

function evidence(ev: Ev): string {
  const rows: [string, string][] = [];
  if (ev.warnings?.length) rows.push(["⚠ Warning", `<strong>${ev.warnings.map(esc).join("<br>")}</strong>`]);
  if (ev.isins_in_message?.length)
    rows.push([
      "ISIN in message",
      ev.isins_in_message.map((m) => `${esc(m.isin)} ${m.valid ? "(check digit OK)" : "<strong>(check digit FAILS)</strong>"}`).join("<br>"),
    ]);
  if (ev.numbers_ignored?.length) rows.push(["Ignored (contract/client no.)", esc(ev.numbers_ignored.join(", "))]);
  if (ev.read_from_message?.fund_name) {
    const sc = Object.entries(ev.read_from_message.share_class).filter(([, v]) => v);
    rows.push([
      "Name in message",
      `${esc(ev.read_from_message.fund_name)}${sc.length ? ` — class words: ${esc(sc.map(([k, v]) => `${k}=${v}`).join(", "))}` : ""}`,
    ]);
  }
  if (ev.name_search) {
    rows.push([
      "Name search in RefData",
      `${ev.name_search.matched ? `matched <strong>${esc(ev.name_search.matched)}</strong>` : "<strong>no single match</strong>"}<br><small>${ev.name_search.candidates.map((c) => `${esc(c.baseName)} (${Math.round(c.coverage * 100)}% of words${c.brand ? "" : ", other brand"})`).join("; ")}</small>`,
    ]);
  }
  if (typeof ev.refdata === "string") rows.push(["RefData", esc(ev.refdata)]);
  else if (ev.refdata) {
    const t = ev.refdata;
    rows.push([
      "RefData",
      `${esc(t.name)}<br>${esc(t.isin)} · ${esc(t.id)} · ${esc(t.asset_type)} · <strong>${esc(t.status)}</strong>${t.liquidation_date ? ` on ${esc(t.liquidation_date)}` : ""}${t.management_company ? ` · ${esc(t.management_company)}` : ""}`,
    ]);
  }
  if (ev.share_classes?.length) rows.push(["Share classes in RefData", ev.share_classes.map(esc).join("<br>")]);
  if (ev.catalog)
    rows.push([
      "Catalogue",
      typeof ev.catalog === "string" ? esc(ev.catalog) : `<strong>${esc(ev.catalog.id)}</strong> ${esc(ev.catalog.name)} (${esc(ev.catalog.isin)})`,
    ]);
  if (ev.earlier_requests)
    rows.push([
      "Earlier requests of the client",
      typeof ev.earlier_requests === "string" ? esc(ev.earlier_requests) : ev.earlier_requests.map(esc).join("<br>"),
    ]);
  if (ev.previous_rejections?.length)
    rows.push(["Rejected before", ev.previous_rejections.map((r) => `${esc(r.id)} ${esc(r.decision)}: ${esc(r.note ?? "no note")}`).join("<br>")]);
  return `<table>${rows.map(([k, v]) => `<tr><th>${esc(k)}</th><td>${v}</td></tr>`).join("")}</table>`;
}

// Costliest mistake first (docs/volumes.md): a reviewer short on time looks at the adds before the questions.
const STAKES: Record<string, number> = { add: 0, map: 1, reject: 2, duplicate: 3, ask_client: 4 };

/** The last automatic approvals, for the weekly sample a person re-checks (README, "how to notice it going wrong"). */
function autoApproved(approved: Proposal[]): string {
  const auto = approved
    .filter((p) => p.review_note?.startsWith(AUTO_APPROVE_PREFIX))
    .sort((a, b) => (b.reviewed_at ?? "").localeCompare(a.reviewed_at ?? ""))
    .slice(0, 20);
  if (!auto.length) return "";
  const rows = auto.map(
    (p) =>
      `<tr><td>${esc(p.reviewed_at?.slice(0, 16).replace("T", " "))}</td><td>${esc(p.id)}</td><td>${esc(p.request_id)}</td><td>${esc(p.decision)}</td><td>${fields(p)}</td><td>${esc((p.evidence as Ev | null)?.path)}</td><td>${esc(p.rationale)}</td></tr>`,
  );
  return `<h2>Approved automatically (last ${auto.length})</h2><p>Sample these each week: a wrong one means a path should leave the auto list.</p>
<table><tr><th>When</th><th>Proposal</th><th>Request</th><th>Decision</th><th>Field</th><th>Path</th><th>Rationale</th></tr>${rows.join("")}</table>`;
}

/**
 * Requests a person rejected and the job will not propose again because nothing changed (ADR 0011): they are open again,
 * with no pending proposal, so without this list nobody would see them. A reviewer cannot edit a proposal: these are
 * answered by hand.
 */
async function stuck(acme: ReviewPort): Promise<string> {
  const rejected = (await acme.proposals({ status: "rejected" })).filter((p) => p.status === "rejected" && !p.review_note?.startsWith(AUTO_REJECT_PREFIX));
  const last = new Map<string, Proposal>();
  for (const p of rejected) if ((last.get(p.request_id)?.created_at ?? "") <= p.created_at) last.set(p.request_id, p);
  const rows: string[] = [];
  for (const p of last.values()) {
    const req = await acme.request(p.request_id);
    if (req.status !== "open" || req.pending_proposal_id) continue;
    rows.push(
      `<tr><td>${esc(req.id)}</td><td>${esc(req.client.first_name)}</td><td>${esc(p.decision)} ${fields(p)}</td><td>${esc(p.review_note)}</td><td>${esc(req.message)}</td></tr>`,
    );
  }
  if (!rows.length) return "";
  return `<h2>Rejected, and nothing changed (${rows.length})</h2><p>The job will not propose these again. Answer them by hand.</p>
<table><tr><th>Request</th><th>Client</th><th>Rejected proposal</th><th>Your note</th><th>Message</th></tr>${rows.join("")}</table>`;
}

async function page(acme: ReviewPort, CSRF: string, shadow: boolean, flash?: string): Promise<string> {
  const pending = (await acme.proposals({ status: "pending" })).sort(
    (a, b) => (STAKES[a.decision] ?? 9) - (STAKES[b.decision] ?? 9) || a.created_at.localeCompare(b.created_at),
  );
  const approved = await acme.proposals({ status: "approved" });
  const cards: string[] = [];
  for (const p of pending) {
    const req = await acme.request(p.request_id);
    const ev = (p.evidence ?? {}) as Ev;
    // The proposal was made against the catalogue of its time: re-check it so a stale add is caught before approving.
    const nowInCatalog = p.decision === "add" && typeof ev.refdata === "object" ? await acme.catalogByIsin(ev.refdata.isin) : undefined;
    if (nowInCatalog)
      ev.warnings = [...(ev.warnings ?? []), `Added to the catalogue since this proposal (${nowInCatalog.id}): reject it, the next job run proposes a map.`];
    cards.push(`<section id="${esc(p.id)}" class="card d-${esc(p.decision)}">
<h2><span class="badge">${esc(p.decision.toUpperCase())}</span> <small>${esc(p.id)} · request ${esc(req.id)} · ${esc(req.client.first_name)} (${esc(req.client.id)}) · ${esc(req.channel)} · ${esc(req.created_at.slice(0, 16).replace("T", " "))}</small></h2>
<p><em>Waiting for you because: ${esc(needsPerson(p, shadow) ?? "eligible for auto-approval (job not run since)")}</em></p>
<blockquote>${esc(req.message)}</blockquote>
<p><strong>${fields(p)}</strong></p>
<p>${esc(p.rationale)}</p>
${evidence(ev)}
${p.client_reply ? `<p>Reply sent on approval:</p><pre>${esc(p.client_reply)}</pre>` : "<p>No reply (duplicate: the earlier request gets the answer).</p>"}
<form method="post" action="/proposals/${esc(p.id)}/approve"><input type="hidden" name="csrf" value="${CSRF}"><input name="note" placeholder="note (optional)" size="40"> <button>Approve</button></form>
<form method="post" action="/proposals/${esc(p.id)}/reject"><input type="hidden" name="csrf" value="${CSRF}"><input name="note" placeholder="why (helps the job)" size="40"> <button>Reject</button></form>
</section>`);
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>Missing funds: review</title>
<style>body{font-family:sans-serif;max-width:60rem;margin:auto}section{border-top:2px solid #999;padding:.5rem 0}th{text-align:left;vertical-align:top;padding-right:1rem;white-space:nowrap}blockquote{background:#f3f3f3;padding:.5rem}pre{white-space:pre-wrap;background:#f8f8f8;padding:.5rem}form{display:inline-block;margin-right:1rem}.flash{background:#ffd;padding:.5rem;border:1px solid #cc9}
.card{border-left:6px solid #999;padding-left:1rem}.badge{color:#fff;background:#999;padding:.1rem .5rem;border-radius:.3rem}
.d-add{border-left-color:#c0392b}.d-add .badge,.c-add{background:#c0392b}
.d-map{border-left-color:#d35400}.d-map .badge,.c-map{background:#d35400}
.d-reject{border-left-color:#8e44ad}.d-reject .badge,.c-reject{background:#8e44ad}
.d-duplicate{border-left-color:#2c3e50}.d-duplicate .badge,.c-duplicate{background:#2c3e50}
.d-ask_client .badge,.c-ask_client{background:#7f8c8d}
.counts span{color:#fff;padding:.1rem .5rem;border-radius:.3rem;margin-right:.5rem}</style>
</head><body><h1>Missing funds: ${pending.length} proposal(s) waiting for a person</h1>
<p class="counts">${Object.keys(STAKES)
    .map((d) => [d, pending.filter((p) => p.decision === d).length] as const)
    .filter(([, n]) => n > 0)
    .map(([d, n]) => `<span class="c-${d}">${n} ${d}</span>`)
    .join("")}</p>
${flash ? `<p class="flash">${esc(flash)}</p>` : ""}
<p>Sorted by what a mistake costs: adds first (red), questions last (grey).</p>
${cards.join("\n") || "<p>Nothing to review.</p>"}
${await stuck(acme)}
${autoApproved(approved)}
</body></html>`;
}

function send(res: ServerResponse, status: number, html: string) {
  // No framing (clickjacking on the Approve button).
  res.writeHead(status, { "content-type": "text/html; charset=utf-8", "x-frame-options": "DENY", "content-security-policy": "frame-ancestors 'none'" });
  res.end(html);
}

/**
 * The server acts with the reviewer token: only forms it rendered itself, carrying `csrf`, may approve or reject.
 */
export const reviewHandler =
  (acme: ReviewPort, CSRF: string, shadow = false) =>
  async (req: IncomingMessage, res: ServerResponse) => {
    try {
      // Only this machine's own address: a page on another site cannot reach the screen through DNS rebinding.
      const host = req.headers.host ?? "";
      if (!/^(localhost|127\.0\.0\.1)(:\d+)?$/.test(host)) return send(res, 421, "Unknown host");
      const origin = req.headers.origin;
      if (req.method === "POST" && origin && origin !== `http://${host}`) return send(res, 403, "Forbidden origin");
      const url = new URL(req.url ?? "/", "http://localhost");
      const m = url.pathname.match(/^\/proposals\/(prop_[\w-]+)\/(approve|reject)$/);
      if (req.method === "POST" && m) {
        const [, id, action] = m as unknown as [string, string, "approve" | "reject"];
        let body = "";
        for await (const chunk of req) body += chunk;
        const form = new URLSearchParams(body);
        if (form.get("csrf") !== CSRF) return send(res, 403, "Forbidden: reload the review screen and try again.");
        const note = form.get("note")?.slice(0, 2000) || `${action === "approve" ? "Approved" : "Rejected"} in the review screen`;
        let flash: string;
        try {
          await (action === "approve" ? acme.approve(id, note) : acme.reject(id, note));
          flash = `${id} ${action === "approve" ? "approved: decision executed and reply sent" : "rejected: the request is open again, the next job run proposes again only if something changed"}.`;
          log(`review_${action}`, { proposal: id });
        } catch (e) {
          const code = e instanceof HttpError ? ((e.body as { error?: { code?: string; message?: string } })?.error?.message ?? e.status) : String(e);
          flash = `${id} could not be ${action}d: ${code}.${action === "approve" ? " If the fund was added in the meantime, reject it: the next job run proposes a map." : ""}`;
        }
        res.writeHead(303, { location: `/?flash=${encodeURIComponent(flash)}` });
        return res.end();
      }
      if (req.method === "GET" && url.pathname === "/") return send(res, 200, await page(acme, CSRF, shadow, url.searchParams.get("flash") ?? undefined));
      send(res, 404, "Not found");
    } catch (e) {
      send(res, 502, `<p>Acme API error: ${esc(e instanceof Error ? e.message : e)}</p>`);
    }
  };
