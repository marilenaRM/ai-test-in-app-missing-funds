// Read-only console for the fake RefData: search an instrument by name or ISIN and open it.
// Like the API, it never lists every instrument: a fixed sample, then you find them by searching.

import type { Reply, Route } from "../http.ts";
import { seedFromString } from "../random.ts";
import { nameScore } from "../search.ts";
import type { RefDataInstrument } from "../types.ts";
import { CHEVRON, CHEVRON_HEAD, chip, code, formatDay, html, meta, page, type Html } from "./layout.ts";

const ASSET_TYPE: Record<RefDataInstrument["asset_type"], string> = {
  fund: "Fund",
  etf: "ETF",
  structured_product: "Structured product",
  private_equity: "Private equity",
};

const COUNTRY: Record<string, string> = { FR: "France", LU: "Luxembourg", IE: "Ireland" };

const SAMPLE_SIZE = 12;
const MAX_RESULTS = 20;

function statusChip(instrument: RefDataInstrument): Html {
  return instrument.status === "active" ? chip("Active", "green") : chip("Liquidated");
}

function orUnknown(value: string | null): Html | string {
  return value ?? html`<span class="muted">Not in RefData</span>`;
}

export function refdataConsoleRoutes(instruments: RefDataInstrument[], acmeConsoleUrl: string): Route[] {
  const byId = new Map(instruments.map((instrument) => [instrument.id, instrument]));
  // Shown before any search: a fixed handful, picked by id so it is the same at every start.
  const sample = [...instruments]
    .sort((a, b) => seedFromString(a.id) - seedFromString(b.id))
    .slice(0, SAMPLE_SIZE)
    .sort((a, b) => a.name.localeCompare(b.name));

  const shell = (title: string, body: Html, status = 200): Reply => ({
    status,
    text: page({ product: "RefData", title, docs: "/openapi.yaml", nav: [{ label: "Instruments", href: "/", current: true }], body }),
    headers: { "content-type": "text/html; charset=utf-8" },
  });

  const table = (rows: RefDataInstrument[], currentId?: string) => html`<table class="table">
    <thead><tr><th>Name</th><th>ISIN</th><th>Type</th><th>Share class</th><th>Status</th>${CHEVRON_HEAD}</tr></thead>
    <tbody>${rows.map(
      (instrument) => html`<tr class="row-link" onclick="location.href='/instruments/${instrument.id}'">
        <td class="wide"><a href="/instruments/${instrument.id}"><strong>${instrument.name}</strong></a>${instrument.id === currentId ? html` ${chip("Viewing")}` : ""}</td>
        <td>${code(instrument.isin)}</td>
        <td class="nowrap">${ASSET_TYPE[instrument.asset_type]}</td>
        <td class="nowrap muted">${instrument.share_class ?? "None"}</td>
        <td class="nowrap">${statusChip(instrument)}</td>
        ${CHEVRON}
      </tr>`,
    )}</tbody>
  </table>`;

  const searchPage = (q: string): Reply => {
    const query = q.trim();
    const compact = query.toUpperCase().replace(/[\s.-]/g, "");
    let results: RefDataInstrument[] = [];
    if (query.length >= 2) {
      const exact = instruments.filter((instrument) => instrument.isin === compact);
      results =
        exact.length > 0
          ? exact
          : instruments
              .map((instrument) => ({ instrument, score: nameScore(query, instrument.name) }))
              .filter((result) => result.score >= 0.3)
              .sort((a, b) => b.score - a.score || a.instrument.name.localeCompare(b.instrument.name))
              .slice(0, MAX_RESULTS)
              .map((result) => result.instrument);
    }
    const searching = query.length >= 2;
    const body = html`
      <header class="page-head">
        <h1>Instruments</h1>
        <p class="lead">Market reference data for funds and ETFs: ISIN, share class, type and status.</p>
      </header>
      <form class="search" method="get" action="/" role="search">
        <input name="q" value="${query}" placeholder="Fund name or ISIN" aria-label="Search RefData" autofocus>
        <button type="submit">Search</button>
      </form>
      <section class="panel panel-flush">
        ${searching
          ? html`<div class="panel-head"><h2>Results</h2><span class="count">${results.length}</span></div>
              <p class="note panel-lead">${results.length === MAX_RESULTS ? `The ${MAX_RESULTS} best matches for “${query}”.` : `Matches for “${query}”, best first.`}</p>
              ${results.length === 0 ? html`<p class="empty">RefData knows nothing matching “${query}”.</p>` : table(results)}`
          : html`<div class="panel-head"><h2>A few instruments</h2></div>
              <p class="note panel-lead">A fixed sample. Search by name or ISIN to find any other.</p>
              ${table(sample)}`}
      </section>`;
    return shell("Instruments", body);
  };

  const instrumentPage = (id: string): Reply => {
    const instrument = byId.get(id);
    if (!instrument) {
      return shell("Not found", html`<a class="crumb" href="/">← Instruments</a><header class="page-head"><h1>No instrument ${id}</h1></header>`, 404);
    }
    const shareClasses = instrument.fund_family_id ? instruments.filter((other) => other.fund_family_id === instrument.fund_family_id) : [];
    const distribution = instrument.distribution === "acc" ? "Accumulating" : instrument.distribution === "dist" ? "Distributing" : null;
    const body = html`
      <a class="crumb" href="/">← Instruments</a>
      <header class="page-head">
        <div class="title-line"><h1>${instrument.name}</h1>${statusChip(instrument)}</div>
        ${meta([
          ASSET_TYPE[instrument.asset_type],
          html`ISIN ${code(instrument.isin)}`,
          html`ID ${code(instrument.id)}`,
          html`<a class="ext-link" href="${acmeConsoleUrl}/catalogue?q=${instrument.isin}">Look it up in the Acme catalogue</a>`,
        ])}
      </header>

      <section class="panel">
        <div class="panel-head"><h2>Details</h2></div>
        <p class="note panel-lead">As RefData has them. RefData is missing some fields for some funds.</p>
        <dl class="facts">
          <div><dt>Share class</dt><dd>${instrument.share_class ?? html`<span class="muted">None: this product has no share classes</span>`}</dd></div>
          <div><dt>Management company</dt><dd>${orUnknown(instrument.management_company)}</dd></div>
          <div><dt>Currency</dt><dd>${instrument.currency}</dd></div>
          <div><dt>Distribution</dt><dd>${orUnknown(distribution)}</dd></div>
          <div><dt>Domicile</dt><dd>${COUNTRY[instrument.domicile] ? `${COUNTRY[instrument.domicile]} (${instrument.domicile})` : instrument.domicile}</dd></div>
          <div><dt>Inception</dt><dd>${orUnknown(instrument.inception_date && formatDay(instrument.inception_date))}</dd></div>
          ${instrument.status === "liquidated" ? html`<div><dt>Liquidated on</dt><dd>${orUnknown(instrument.liquidation_date && formatDay(instrument.liquidation_date))}</dd></div>` : ""}
          <div><dt>Fund family</dt><dd>${instrument.fund_family_id ? code(instrument.fund_family_id) : html`<span class="muted">None</span>`}</dd></div>
        </dl>
      </section>

      ${shareClasses.length > 0
        ? html`<section class="panel panel-flush">
            <div class="panel-head"><h2>Share classes of this fund</h2><span class="count">${shareClasses.length}</span></div>
            <p class="note panel-lead">Each share class is its own instrument, with its own ISIN, fees and price.</p>
            ${table(shareClasses, instrument.id)}
          </section>`
        : ""}`;
    return shell(instrument.name, body);
  };

  return [
    { method: "GET", pattern: "/", handler: (ctx) => searchPage(ctx.query.get("q") ?? "") },
    { method: "GET", pattern: "/instruments/:id", handler: (ctx) => instrumentPage(ctx.params.id) },
  ];
}
