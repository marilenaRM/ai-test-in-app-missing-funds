// Shared shell for the read-only consoles. Plain HTML and inline CSS, no dependencies.
// A plain, neutral look: colours declared here as plain values, light and dark following the
// system, a 56px top bar whose current pill is the only solid one on the page, panels on a ground, tinted status
// chips, rows that are links, no underlined links, and three voices told apart: the client's words in a blue frame,
// what the job wrote in a teal frame, the page's own words plain.

export type Tone = "neutral" | "blue" | "orange" | "green" | "red" | "purple";

export function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Tagged template that escapes interpolated values, except nested Html.
export class Html {
  value: string;
  constructor(value: string) {
    this.value = value;
  }
  toString() {
    return this.value;
  }
}

export function html(strings: TemplateStringsArray, ...values: unknown[]): Html {
  let out = strings[0];
  values.forEach((value, index) => {
    out += render(value) + strings[index + 1];
  });
  return new Html(out);
}

function render(value: unknown): string {
  if (value instanceof Html) return value.value;
  if (Array.isArray(value)) return value.map(render).join("");
  if (value === null || value === undefined || value === false) return "";
  return escapeHtml(value);
}

export function chip(label: string, tone: Tone = "neutral"): Html {
  return html`<span class="chip chip-${tone}">${label}</span>`;
}

export function code(value: string): Html {
  return html`<code>${value}</code>`;
}

// Facts on one line, separated by a middle dot.
export function meta(items: Array<Html | string | false | null | undefined>): Html {
  const shown = items.filter((item): item is Html | string => Boolean(item));
  return html`<p class="meta">${shown.map((item, index) => html`${index > 0 ? html`<span class="sep" aria-hidden="true">·</span>` : ""}<span>${item}</span>`)}</p>`;
}

// The last cell of a row that is a link.
export const CHEVRON = new Html('<td class="chev" aria-hidden="true">›</td>');
export const CHEVRON_HEAD = new Html('<th class="chev" aria-hidden="true"></th>');

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const PARIS = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Europe/Paris",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

// "12 Oct, 08:12" in Paris time; "13 Sep 2025" for another year.
export function formatDate(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const parts = Object.fromEntries(PARIS.formatToParts(date).map((part) => [part.type, part.value]));
  const day = `${Number(parts.day)} ${MONTHS[Number(parts.month) - 1]}`;
  const thisYear = PARIS.formatToParts(new Date()).find((part) => part.type === "year")?.value;
  return parts.year === thisYear ? `${day}, ${parts.hour}:${parts.minute}` : `${day} ${parts.year}`;
}

// "10 Jul 2011" for a plain date ("2011-07-10").
export function formatDay(day: string | null): string {
  if (!day) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  return match ? `${Number(match[3])} ${MONTHS[Number(match[2]) - 1]} ${match[1]}` : day;
}

export type Shell = {
  product: string;
  title: string;
  nav: Array<{ label: string; href: string; current: boolean; count?: number }>;
  docs: string;
  body: Html;
};

export function page(shell: Shell): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(shell.title)} · ${escapeHtml(shell.product)}</title>
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent(FAVICON)}">
<style>${CSS}</style>
</head>
<body>
<header class="topbar">
  <div class="topbar-inner">
    <a class="wordmark" href="/"><span class="brandmark" aria-hidden="true">${BRAND_GLYPH}</span><span>${escapeHtml(shell.product)}</span></a>
    <span class="chip chip-purple" title="Synthetic data">Sandbox</span>
    <nav class="pills" aria-label="Sections">
      ${shell.nav
        .map(
          (item) =>
            `<a class="pill${item.current ? " pill-current" : ""}" href="${item.href}"${item.current ? ' aria-current="page"' : ""}>${escapeHtml(item.label)}${
              item.count !== undefined ? `<span class="pill-count" title="Waiting for a reviewer">${item.count}</span>` : ""
            }</a>`,
        )
        .join("")}
    </nav>
    <a class="ext-link topbar-link" href="${shell.docs}">API spec</a>
  </div>
</header>
<main class="content">${shell.body.value}</main>
</body>
</html>`;
}

// A generic placeholder mark for the fictional Acme: three rising bars.
const BRAND_PATHS =
  '<rect x="4" y="13" width="4" height="7" rx="1.5"/>' +
  '<rect x="10" y="9" width="4" height="11" rx="1.5"/>' +
  '<rect x="16" y="4" width="4" height="16" rx="1.5"/>';

const BRAND_GLYPH = `<svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">${BRAND_PATHS}</svg>`;

// Favicon: the mark on a black tile, inverted in dark mode.
const FAVICON =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32"><title>Acme</title>' +
  "<style>.tile{fill:#000000}.glyph{fill:#f5f6f7}@media (prefers-color-scheme: dark){.tile{fill:#ffffff}.glyph{fill:#000000}}</style>" +
  `<rect class="tile" width="32" height="32" rx="9"/><g class="glyph"><g transform="translate(6 6) scale(0.8333333)">${BRAND_PATHS}</g></g></svg>`;

// Every text colour below meets WCAG AA (4.5:1) on the surfaces it is used on, in both themes.
const CSS = `
:root {
  color-scheme: light;
  --ground: #edf0f5; --surface: #fff; --record: #f5f6f7; --inset: #edf0f5; --chip: #e2e5eb;
  --ink: #131314; --ink-2: #3d4047; --ink-3: #62666e; --ink-4: #969ba3;
  --line: #00000014; --line-strong: #00000026; --divider: #dadde3; --row-hover: rgb(0 0 0 / 4%);
  --inverse: #000; --on-inverse: #f5f6f7; --focus: #3a84de;
  --brand: #1f6f6b; --brand-tint: #eaf6f5; --brand-line: #6fbcb6;
  --blue: #2a56a5; --blue-tint: #e8effd; --blue-line: #7ea2e6;
  --orange: #9a4a1c; --orange-tint: #fcf0e6;
  --green: #00662a; --green-tint: #dcf2e4;
  --red: #a00000; --red-tint: #fbe0e0;
  --purple: #5640ad; --purple-tint: #efebfc;
  --sans: Inter, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif;
  --mono: ui-monospace, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace;
}
@media (prefers-color-scheme: dark) {
  :root {
    color-scheme: dark;
    --ground: #000; --surface: #161618; --record: #0e0e0f; --inset: #26272b; --chip: #2e2f33;
    --ink: #f5f6f7; --ink-2: #dadde3; --ink-3: #9a9ea6; --ink-4: #6c717a;
    --line: #ffffff14; --line-strong: #ffffff26; --divider: #2e2f33; --row-hover: rgb(255 255 255 / 5%);
    --inverse: #fff; --on-inverse: #131314; --focus: #8dadff;
    --brand: #8fd9d2; --brand-tint: #12201f; --brand-line: #3f8f89;
    --blue: #b5ceff; --blue-tint: #18213a; --blue-line: #4f6fae;
    --orange: #f0b48c; --orange-tint: #2a1e16;
    --green: #7fd29c; --green-tint: #0f2617;
    --red: #f08a8a; --red-tint: #2e0f0f;
    --purple: #c9bcff; --purple-tint: #231d3a;
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; }
body { background: var(--ground); color: var(--ink); font: 400 14px/20px var(--sans); -webkit-font-smoothing: antialiased; font-variant-numeric: tabular-nums; text-rendering: optimizeLegibility; }
h1, h2, h3, p, dl, dd, dt, ul { margin: 0; }
ul { padding: 0; list-style: none; }
a { color: inherit; text-decoration: none; }
:focus-visible { outline: 2px solid var(--focus); outline-offset: 2px; border-radius: 6px; }
code { font: 12px/18px var(--mono); background: var(--inset); color: var(--ink-2); padding: 1px 6px; border-radius: 4px; white-space: nowrap; }
strong { font-weight: 600; }

/* Top bar */
.topbar { position: sticky; top: 0; z-index: 10; height: 56px; background: var(--surface); border-bottom: 1px solid var(--line); }
.topbar-inner { max-width: 1360px; margin: 0 auto; height: 100%; padding: 0 40px; display: flex; align-items: center; gap: 12px; }
.wordmark { display: inline-flex; align-items: center; gap: 10px; font: 600 16px/32px var(--sans); letter-spacing: -0.01em; white-space: nowrap; }
.brandmark { width: 32px; height: 32px; border-radius: 9px; background: var(--inverse); color: var(--surface); display: inline-grid; place-items: center; flex: none; }
.pills { display: flex; align-items: center; gap: 2px; margin-left: 8px; padding-left: 16px; border-left: 1px solid var(--divider); height: 24px; }
.pill { display: inline-flex; align-items: center; gap: 8px; height: 32px; padding: 0 12px; border-radius: 999px; font-weight: 500; color: var(--ink-3); white-space: nowrap; transition: background 150ms ease, color 150ms ease; }
.pill:hover { background: var(--row-hover); color: var(--ink); }
.pill-current, .pill-current:hover { background: var(--inverse); color: var(--on-inverse); }
.pill-count { min-width: 20px; height: 18px; padding: 0 6px; border-radius: 999px; display: inline-grid; place-items: center; font: 600 11px/18px var(--sans); background: var(--orange-tint); color: var(--orange); }
.pill-current .pill-count { background: rgb(127 127 127 / 28%); color: inherit; }
.topbar .topbar-link { margin-left: auto; padding: 6px 12px; border-radius: 999px; font-size: 13px; color: var(--ink-3); }
.topbar .topbar-link:hover { color: var(--ink); }

/* Page */
.content { max-width: 1360px; margin: 0 auto; padding: 32px 40px 72px; }
.crumb { display: inline-flex; align-items: center; gap: 6px; color: var(--ink-2); font-weight: 500; margin: -4px 0 12px -8px; padding: 4px 8px; border-radius: 999px; transition: background 150ms ease; }
.crumb:hover { background: var(--row-hover); color: var(--ink); }
.page-head { margin-bottom: 24px; }
.page-head h1 { font: 600 28px/36px var(--sans); letter-spacing: -0.02em; }
.title-line { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
.lead { font-size: 15px; line-height: 22px; color: var(--ink-2); max-width: 72ch; margin-top: 6px; text-wrap: pretty; }
.meta { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; margin-top: 8px; color: var(--ink-2); }
.meta .sep { color: var(--ink-4); }
.meta code { background: var(--surface); box-shadow: inset 0 0 0 1px var(--line); }
.note { font-size: 13px; line-height: 18px; color: var(--ink-3); text-wrap: pretty; }
.muted { color: var(--ink-3); }
.nowrap { white-space: nowrap; }

/* Panels */
.panel { background: var(--surface); border: 1px solid var(--line); border-radius: 12px; padding: 24px 28px; margin-bottom: 16px; }
.panel-head { display: flex; align-items: center; gap: 8px; }
.panel-head h2 { font: 600 16px/24px var(--sans); }
.panel-lead { margin: 2px 0 16px; }
.panel-flush { padding: 0; overflow: hidden; }
.panel-flush > .panel-head, .panel-flush > .panel-lead { padding-left: 28px; padding-right: 28px; }
.panel-flush > .panel-head { padding-top: 20px; }
.count { display: inline-grid; place-items: center; min-width: 22px; height: 20px; padding: 0 7px; border-radius: 999px; background: var(--inset); color: var(--ink-2); font: 600 12px/20px var(--sans); }

/* Filters: outlined, the selected one tinted (the solid pill is the top bar's) */
.filters { display: flex; gap: 6px; flex-wrap: wrap; margin-bottom: 16px; }
.filter { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--line-strong); background: var(--surface); font-weight: 500; color: var(--ink-2); font-size: 13px; transition: background 150ms ease; }
.filter:hover { background: var(--row-hover); }
.filter-current, .filter-current:hover { background: var(--surface); border-color: var(--ink); box-shadow: inset 0 0 0 1px var(--ink); color: var(--ink); }
.filter .n { color: var(--ink-3); font-weight: 400; }

/* Tables */
.table { width: 100%; border-collapse: collapse; }
.table th { text-align: left; font: 500 12px/16px var(--sans); color: var(--ink-3); padding: 12px 16px; border-bottom: 1px solid var(--line); white-space: nowrap; }
.table td { padding: 14px 16px; border-bottom: 1px solid var(--line); vertical-align: middle; }
.table tr:last-child td { border-bottom: 0; }
.table th:first-child, .table td:first-child { padding-left: 28px; }
.table th:last-child, .table td:last-child { padding-right: 20px; }
.table td.grow { width: 100%; max-width: 0; }
.table td.wide { width: 100%; }
.table th.chev, .table td.chev { width: 1%; padding-left: 0; color: var(--ink-4); font-size: 18px; line-height: 1; text-align: right; }
.row-link { cursor: pointer; transition: background 150ms ease; }
.row-link:hover { background: var(--row-hover); }
.row-link td.chev { transition: transform 150ms ease, color 150ms ease; }
.row-link:hover td.chev { color: var(--ink); transform: translateX(3px); }
.excerpt { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--ink-2); }
.empty { padding: 32px 28px; color: var(--ink-3); }

/* Chips: a status is a tint as well as a colour */
.chip { display: inline-flex; align-items: center; height: 22px; padding: 0 9px; border-radius: 999px; font: 500 12px/22px var(--sans); white-space: nowrap; background: var(--chip); color: var(--ink-2); }
.chip-blue { background: var(--blue-tint); color: var(--blue); }
.chip-orange { background: var(--orange-tint); color: var(--orange); }
.chip-green { background: var(--green-tint); color: var(--green); }
.chip-red { background: var(--red-tint); color: var(--red); }
.chip-purple { background: var(--purple-tint); color: var(--purple); }
.decision { font-weight: 600; color: var(--ink); }

/* Facts */
.facts { display: grid; grid-template-columns: repeat(auto-fill, minmax(220px, 1fr)); gap: 16px 32px; }
.facts .span-2 { grid-column: span 2; }
.facts dt { font: 500 12px/16px var(--sans); color: var(--ink-3); margin-bottom: 4px; }
.facts dd { color: var(--ink); overflow-wrap: anywhere; }
.facts dd .note { margin-top: 2px; }

/* Voices: the client (blue), the job (teal), a reviewer (blue, smaller) */
.voice { border: 1px solid var(--blue-line); border-left-width: 3px; background: var(--blue-tint); border-radius: 8px; padding: 14px 18px; }
.voice-caption { font: 500 12px/16px var(--sans); color: var(--blue); margin-bottom: 6px; }
.voice-body { white-space: pre-wrap; overflow-wrap: anywhere; font-size: 15px; line-height: 23px; color: var(--ink); }
.voice-sm .voice-body { font-size: 14px; line-height: 20px; }
.proposal { border: 1px solid var(--line); border-left: 3px solid var(--brand-line); border-radius: 8px; background: var(--record); overflow: hidden; }
.proposal + .proposal { margin-top: 12px; }
.proposal-head { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; padding: 12px 18px; background: var(--brand-tint); border-bottom: 1px solid var(--line); }
.proposal-head .note { margin-left: auto; }
.proposal-body { padding: 16px 18px 18px; }
.label { font: 500 12px/16px var(--sans); color: var(--ink-3); margin: 18px 0 6px; }
.label:first-child { margin-top: 0; }
.text { white-space: pre-wrap; overflow-wrap: anywhere; }
.reply { background: var(--surface); border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; white-space: pre-wrap; overflow-wrap: anywhere; }
pre.json { margin: 0; font: 12px/18px var(--mono); background: var(--surface); border: 1px solid var(--line); border-radius: 8px; padding: 12px 14px; overflow: auto; max-height: 320px; color: var(--ink-2); }

/* Lists */
.timeline li { display: grid; grid-template-columns: 132px 1fr; gap: 16px; padding: 10px 0; border-bottom: 1px solid var(--line); align-items: baseline; }
.timeline li:first-child { padding-top: 0; }
.timeline li:last-child { border-bottom: 0; padding-bottom: 0; }
.timeline .detail { display: block; color: var(--ink-3); margin-top: 2px; white-space: pre-wrap; overflow-wrap: anywhere; }

/* Search */
.search { display: flex; gap: 8px; margin-bottom: 16px; max-width: 560px; }
.search input { flex: 1; height: 40px; padding: 0 16px; border-radius: 999px; border: 1px solid var(--line-strong); background: var(--surface); color: var(--ink); font: inherit; }
.search input::placeholder { color: var(--ink-3); }
.search input:focus { outline: none; border-color: var(--focus); box-shadow: 0 0 0 3px rgb(58 132 222 / 18%); }
.search button { height: 40px; padding: 0 18px; border-radius: 999px; border: 1px solid var(--line-strong); background: var(--surface); color: var(--ink); font: 500 14px/20px var(--sans); cursor: pointer; transition: background 150ms ease; }
.search button:hover { background: var(--row-hover); }

/* Links: weight and an arrow, never an underline */
.text-link, .ext-link { font-weight: 500; border-radius: 4px; padding: 0 2px; margin: 0 -2px; transition: background 150ms ease; }
.text-link::after { content: "→"; display: inline-block; margin-left: 4px; transition: transform 150ms ease; }
.ext-link::after { content: "↗"; display: inline-block; margin-left: 3px; transition: transform 150ms ease; }
.text-link:hover, .ext-link:hover { background: var(--row-hover); }
.text-link:hover::after, .ext-link:hover::after { transform: translateX(2px); }

@media (max-width: 760px) {
  .topbar-inner, .content { padding-left: 20px; padding-right: 20px; }
  .topbar .chip { display: none; }
  .table th:first-child, .table td:first-child { padding-left: 16px; }
  .facts .span-2 { grid-column: auto; }
}
`;
