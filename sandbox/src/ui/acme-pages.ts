// Read-only console for the fake Acme: the request queue, proposals and the catalogue, as operations sees them.
// It reads the same in-memory state as the API and changes nothing.

import type { Reply, Route } from "../http.ts";
import type { CatalogInstrument, RefDataInstrument } from "../types.ts";
import type { HistoryEvent, Proposal, RequestState, RequestStatus } from "../acme.ts";
import { CHEVRON, CHEVRON_HEAD, chip, code, formatDate, html, meta, page, type Html, type Tone } from "./layout.ts";

export type AcmeState = {
  requests: Map<string, RequestState>;
  proposals: Map<string, Proposal>;
  catalog: CatalogInstrument[];
  initialCatalogIds: Set<string>;
  refdataById: Map<string, RefDataInstrument>;
  refdataConsoleUrl: string;
};

// Colour says who acts: blue when a decision waits for a reviewer, green once done, neutral otherwise.
const REQUEST_STATUS: Record<RequestStatus, { label: string; tone: Tone }> = {
  open: { label: "Open", tone: "neutral" },
  pending_review: { label: "Pending review", tone: "blue" },
  waiting_client: { label: "Waiting for client", tone: "neutral" },
  resolved: { label: "Resolved", tone: "green" },
};

const PROPOSAL_STATUS: Record<Proposal["status"], { label: string; tone: Tone }> = {
  pending: { label: "Pending", tone: "blue" },
  approved: { label: "Approved", tone: "green" },
  rejected: { label: "Rejected", tone: "orange" },
  withdrawn: { label: "Withdrawn", tone: "neutral" },
};

const DECISION_LABEL: Record<Proposal["decision"], string> = {
  add: "Add",
  map: "Map",
  reject: "Reject",
  ask_client: "Ask client",
  duplicate: "Duplicate",
};

const REPLY_LABEL: Record<Proposal["status"], string> = {
  pending: "Reply to the client, sent on approval",
  approved: "Reply sent to the client",
  rejected: "Reply to the client, not sent",
  withdrawn: "Reply to the client, not sent",
};

const CHANNEL_LABEL: Record<string, string> = { app: "In-app", email: "Email", chat: "Chat" };

const EVENT_LABEL: Record<string, string> = {
  received: "Received",
  proposal_created: "Proposal created",
  proposal_withdrawn: "Proposal withdrawn",
  proposal_approved: "Proposal approved",
  proposal_rejected: "Proposal rejected",
  reply_sent: "Reply sent to the client",
};

function htmlReply(body: string): Reply {
  return { status: 200, text: body, headers: { "content-type": "text/html; charset=utf-8" } };
}

function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

export function acmeConsoleRoutes(state: AcmeState): Route[] {
  const pendingCount = () => [...state.proposals.values()].filter((proposal) => proposal.status === "pending").length;

  const shell = (title: string, current: "requests" | "proposals" | "catalogue", body: Html, status = 200): Reply => ({
    ...htmlReply(
      page({
        product: "Acme",
        title,
        docs: "/openapi.yaml",
        nav: [
          { label: "Requests", href: "/", current: current === "requests" },
          { label: "Proposals", href: "/proposals", current: current === "proposals", count: pendingCount() || undefined },
          { label: "Catalogue", href: "/catalogue", current: current === "catalogue" },
        ],
        body,
      }),
    ),
    status,
  });

  const catalogEntry = (id: string | null) => state.catalog.find((entry) => entry.id === id);

  // What a proposal is about, in a table cell: the instrument when there is one, otherwise the reason.
  const about = (proposal: Proposal): Html | string => {
    if (proposal.decision === "add" && proposal.refdata_instrument_id) {
      return state.refdataById.get(proposal.refdata_instrument_id)?.name ?? html`${code(proposal.refdata_instrument_id)} <span class="muted">unknown to RefData</span>`;
    }
    if (proposal.decision === "map" && proposal.catalog_instrument_id) {
      return catalogEntry(proposal.catalog_instrument_id)?.name ?? code(proposal.catalog_instrument_id);
    }
    if (proposal.decision === "duplicate" && proposal.duplicate_of) {
      const original = state.requests.get(proposal.duplicate_of);
      return html`Follow-up to ${original ? `${original.client.first_name}'s request of ${formatDate(original.created_at)}` : code(proposal.duplicate_of)}`;
    }
    return proposal.reason_code ? code(proposal.reason_code) : "";
  };

  const filters = (base: string, current: string | null, items: Array<{ key: string | null; label: string; n: number }>) =>
    html`<nav class="filters" aria-label="Filter by status">${items.map(
      (item) => html`<a class="filter${item.key === current ? " filter-current" : ""}" href="${item.key ? `${base}?status=${item.key}` : base}"${item.key === current ? html` aria-current="page"` : ""}>${item.label} <span class="n">${item.n}</span></a>`,
    )}</nav>`;

  const requestsPage = (status: string | null): Reply => {
    const all = [...state.requests.values()];
    const shown = all.filter((request) => !status || request.status === status);
    const body = html`
      <header class="page-head">
        <h1>Requests</h1>
        <p class="lead">Clients who can't find a fund in Acme. The job proposes a decision for each request, and a reviewer in operations approves it before anything happens.</p>
      </header>
      ${filters("/", status, [
        { key: null, label: "All", n: all.length },
        ...(Object.keys(REQUEST_STATUS) as RequestStatus[]).map((key) => ({
          key,
          label: REQUEST_STATUS[key].label,
          n: all.filter((request) => request.status === key).length,
        })),
      ])}
      <section class="panel panel-flush">
        ${shown.length === 0
          ? html`<p class="empty">No request with this status.</p>`
          : html`<table class="table">
            <thead><tr><th>Received</th><th>Client</th><th>Message</th><th>Channel</th><th>Status</th>${CHEVRON_HEAD}</tr></thead>
            <tbody>${shown.map(
              (request) => html`<tr class="row-link" onclick="location.href='/requests/${request.id}'">
                <td class="nowrap muted">${formatDate(request.created_at)}</td>
                <td class="nowrap"><a href="/requests/${request.id}"><strong>${request.client.first_name}</strong></a></td>
                <td class="grow"><span class="excerpt">${oneLine(request.message)}</span></td>
                <td class="nowrap muted">${CHANNEL_LABEL[request.channel] ?? request.channel}</td>
                <td class="nowrap">${chip(REQUEST_STATUS[request.status].label, REQUEST_STATUS[request.status].tone)}</td>
                ${CHEVRON}
              </tr>`,
            )}</tbody>
          </table>`}
      </section>`;
    return shell("Requests", "requests", body);
  };

  const proposalTarget = (proposal: Proposal): Html | "" => {
    if (proposal.decision === "add" && proposal.refdata_instrument_id) {
      const instrument = state.refdataById.get(proposal.refdata_instrument_id);
      return html`<div class="span-2"><dt>Instrument to add</dt><dd>${instrument?.name ?? html`<span class="muted">Unknown to RefData</span>`}
        <p class="note">${instrument ? html`${code(instrument.isin)} · ` : ""}<a class="ext-link" href="${state.refdataConsoleUrl}/instruments/${proposal.refdata_instrument_id}">${proposal.refdata_instrument_id} in RefData</a></p></dd></div>`;
    }
    if (proposal.decision === "map" && proposal.catalog_instrument_id) {
      const entry = catalogEntry(proposal.catalog_instrument_id);
      return html`<div class="span-2"><dt>Catalogue entry</dt><dd>${entry?.name ?? html`<span class="muted">Not in the catalogue</span>`}
        <p class="note">${entry ? html`${code(entry.isin)} · ` : ""}${code(proposal.catalog_instrument_id)}</p></dd></div>`;
    }
    if (proposal.decision === "duplicate" && proposal.duplicate_of) {
      return html`<div class="span-2"><dt>Follow-up to</dt><dd><a class="text-link" href="/requests/${proposal.duplicate_of}">${about(proposal)}</a></dd></div>`;
    }
    return "";
  };

  const proposalCard = (proposal: Proposal): Html => {
    const status = PROPOSAL_STATUS[proposal.status];
    return html`<article class="proposal">
      <div class="proposal-head">
        <span class="decision">${DECISION_LABEL[proposal.decision]}</span>
        ${chip(status.label, status.tone)}
        ${code(proposal.id)}
        <span class="note">Proposed ${formatDate(proposal.created_at)}${proposal.reviewed_at ? ` · Reviewed ${formatDate(proposal.reviewed_at)}` : ""}</span>
      </div>
      <div class="proposal-body">
        <dl class="facts">
          ${proposalTarget(proposal)}
          ${proposal.reason_code ? html`<div><dt>Reason</dt><dd>${code(proposal.reason_code)}</dd></div>` : ""}
          ${proposal.confidence !== null ? html`<div><dt>Confidence</dt><dd>${Math.round(proposal.confidence * 100)}%</dd></div>` : ""}
        </dl>
        <p class="label">Rationale</p>
        <p class="text">${proposal.rationale}</p>
        ${proposal.client_reply ? html`<p class="label">${REPLY_LABEL[proposal.status]}</p><div class="reply">${proposal.client_reply}</div>` : ""}
        ${proposal.evidence !== null ? html`<p class="label">Evidence</p><pre class="json">${JSON.stringify(proposal.evidence, null, 2)}</pre>` : ""}
        ${proposal.review_note
          ? html`<p class="label">Reviewer's note</p><div class="voice voice-sm"><p class="voice-body">${proposal.review_note}</p></div>`
          : ""}
      </div>
    </article>`;
  };

  const resolutionSentence = (resolution: { [key: string]: unknown }): Html => {
    const entry = catalogEntry(typeof resolution.catalog_instrument_id === "string" ? resolution.catalog_instrument_id : null);
    const entryLink = entry ? html`<a class="text-link" href="/catalogue?q=${entry.isin}">${entry.name}</a>` : "an entry no longer in the catalogue";
    const reason = typeof resolution.reason_code === "string" ? code(resolution.reason_code) : "";
    switch (resolution.type) {
      case "added":
        return html`Added ${entryLink} to the catalogue, and sent the reply.`;
      case "mapped":
        return html`Pointed the client to ${entryLink}, already in the catalogue, and sent the reply.`;
      case "rejected":
        return html`Rejected for ${reason}, and sent the reply.`;
      case "asked_client":
        return html`Asked the client a question (${reason}). Waiting for their answer.`;
      case "duplicate": {
        const id = String(resolution.duplicate_of);
        return html`Closed as a follow-up to <a class="text-link" href="/requests/${id}">an earlier request</a>. No reply sent.`;
      }
      default:
        return html`${JSON.stringify(resolution)}`;
    }
  };

  const historyItem = (event: HistoryEvent): Html => {
    const detail = typeof event.message === "string" ? event.message : typeof event.note === "string" ? event.note : null;
    return html`<li><span class="muted">${formatDate(event.at)}</span><span>${EVENT_LABEL[event.type] ?? event.type}${
      typeof event.proposal_id === "string" ? html` ${code(event.proposal_id)}` : ""
    }${detail ? html`<span class="detail">${detail}</span>` : ""}</span></li>`;
  };

  const requestPage = (id: string): Reply => {
    const request = state.requests.get(id);
    if (!request) {
      return shell("Not found", "requests", html`<a class="crumb" href="/">← Requests</a><header class="page-head"><h1>No request ${id}</h1></header>`, 404);
    }
    const proposals = [...state.proposals.values()].filter((proposal) => proposal.request_id === id).reverse();
    const others = [...state.requests.values()].filter((other) => other.client.id === request.client.id && other.id !== id);
    const status = REQUEST_STATUS[request.status];
    const channel = CHANNEL_LABEL[request.channel] ?? request.channel;
    const body = html`
      <a class="crumb" href="/">← Requests</a>
      <header class="page-head">
        <div class="title-line"><h1>${request.client.first_name}</h1>${chip(status.label, status.tone)}</div>
        ${meta([`${channel}, received ${formatDate(request.created_at)}`, html`Request ${code(request.id)}`, html`Client ${code(request.client.id)}`])}
      </header>

      <section class="panel">
        <div class="panel-head"><h2>Message</h2></div>
        <p class="note panel-lead">As the client wrote it.</p>
        <div class="voice"><p class="voice-caption">${request.client.first_name}</p><p class="voice-body">${request.message}</p></div>
      </section>

      <section class="panel">
        <div class="panel-head"><h2>Proposals</h2>${proposals.length > 0 ? html`<span class="count">${proposals.length}</span>` : ""}</div>
        <p class="note panel-lead">What the job proposed, newest first. Nothing happens until a reviewer approves.</p>
        ${proposals.length === 0 ? html`<p class="muted">No proposal yet.</p>` : proposals.map(proposalCard)}
      </section>

      ${request.resolution
        ? html`<section class="panel"><div class="panel-head"><h2>Resolution</h2></div><p class="note panel-lead">What approving the proposal did.</p><p>${resolutionSentence(request.resolution)}</p></section>`
        : ""}

      <section class="panel">
        <div class="panel-head"><h2>Other requests from ${request.client.first_name}</h2>${others.length > 0 ? html`<span class="count">${others.length}</span>` : ""}</div>
        ${others.length === 0
          ? html`<p class="note" style="margin-top:4px">None.</p>`
          : html`<ul class="timeline" style="margin-top:16px">${others.map(
              (other) => html`<li><span class="muted">${formatDate(other.created_at)}</span><a class="text-link" href="/requests/${other.id}">${oneLine(other.message).slice(0, 140)}${oneLine(other.message).length > 140 ? "…" : ""}</a></li>`,
            )}</ul>`}
      </section>

      <section class="panel">
        <div class="panel-head"><h2>History</h2></div>
        <ul class="timeline" style="margin-top:16px">${request.history.map(historyItem)}</ul>
      </section>`;
    return shell(request.client.first_name, "requests", body);
  };

  const proposalsPage = (status: string | null): Reply => {
    const all = [...state.proposals.values()].reverse();
    const shown = all.filter((proposal) => !status || proposal.status === status);
    const body = html`
      <header class="page-head">
        <h1>Proposals</h1>
        <p class="lead">Decisions the job proposed, newest first. Reviewers approve or reject them through the API with the reviewer token, from the review screen you build.</p>
      </header>
      ${filters("/proposals", status, [
        { key: null, label: "All", n: all.length },
        ...(Object.keys(PROPOSAL_STATUS) as Array<Proposal["status"]>).map((key) => ({
          key,
          label: PROPOSAL_STATUS[key].label,
          n: all.filter((proposal) => proposal.status === key).length,
        })),
      ])}
      <section class="panel panel-flush">
        ${shown.length === 0
          ? html`<p class="empty">${all.length === 0 ? "No proposal yet. Run your job to create some." : "No proposal with this status."}</p>`
          : html`<table class="table">
            <thead><tr><th>Proposed</th><th>Client</th><th>Decision</th><th>About</th><th>Status</th>${CHEVRON_HEAD}</tr></thead>
            <tbody>${shown.map((proposal) => {
              const request = state.requests.get(proposal.request_id);
              const proposalStatus = PROPOSAL_STATUS[proposal.status];
              return html`<tr class="row-link" onclick="location.href='/requests/${proposal.request_id}'">
                <td class="nowrap muted">${formatDate(proposal.created_at)}</td>
                <td class="nowrap"><a href="/requests/${proposal.request_id}"><strong>${request?.client.first_name ?? proposal.request_id}</strong></a></td>
                <td class="nowrap"><span class="decision">${DECISION_LABEL[proposal.decision]}</span></td>
                <td class="wide">${about(proposal)}</td>
                <td class="nowrap">${chip(proposalStatus.label, proposalStatus.tone)}</td>
                ${CHEVRON}
              </tr>`;
            })}</tbody>
          </table>`}
      </section>`;
    return shell("Proposals", "proposals", body);
  };

  const cataloguePage = (q: string): Reply => {
    const query = q.trim();
    const needle = query.toLowerCase();
    const compact = needle.replace(/[\s.-]/g, "");
    const entries = state.catalog
      .filter((entry) => !needle || entry.name.toLowerCase().includes(needle) || (compact.length > 0 && entry.isin.toLowerCase().includes(compact)))
      .sort((a, b) => b.added_at.localeCompare(a.added_at));
    const body = html`
      <header class="page-head">
        <h1>Catalogue</h1>
        <p class="lead">The instruments clients can already add to their portfolio, newest first. Approving an add proposal adds one here.</p>
      </header>
      <form class="search" method="get" action="/catalogue" role="search">
        <input name="q" value="${query}" placeholder="Name or ISIN" aria-label="Search the catalogue">
        <button type="submit">Search</button>
      </form>
      <section class="panel panel-flush">
        ${entries.length === 0
          ? html`<p class="empty">Nothing in the catalogue matches “${query}”.</p>`
          : html`<table class="table">
            <thead><tr><th>Name</th><th>ISIN</th><th>Catalogue ID</th><th>RefData ID</th><th>Added</th></tr></thead>
            <tbody>${entries.map(
              (entry) => html`<tr>
                <td class="wide"><strong>${entry.name}</strong>${state.initialCatalogIds.has(entry.id) ? "" : html` ${chip("Added by a proposal", "green")}`}</td>
                <td>${code(entry.isin)}</td>
                <td>${code(entry.id)}</td>
                <td class="nowrap"><a class="ext-link" href="${state.refdataConsoleUrl}/instruments/${entry.refdata_instrument_id}">${entry.refdata_instrument_id}</a></td>
                <td class="nowrap muted">${formatDate(entry.added_at)}</td>
              </tr>`,
            )}</tbody>
          </table>`}
      </section>
      <p class="note">${query ? `${entries.length} of ${state.catalog.length} instruments` : `${state.catalog.length} instruments`}</p>`;
    return shell("Catalogue", "catalogue", body);
  };

  return [
    { method: "GET", pattern: "/", handler: (ctx) => requestsPage(ctx.query.get("status")) },
    { method: "GET", pattern: "/requests/:id", handler: (ctx) => requestPage(ctx.params.id) },
    { method: "GET", pattern: "/proposals", handler: (ctx) => proposalsPage(ctx.query.get("status")) },
    { method: "GET", pattern: "/catalogue", handler: (ctx) => cataloguePage(ctx.query.get("q") ?? "") },
  ];
}
