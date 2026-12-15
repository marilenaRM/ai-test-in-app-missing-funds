import type { AcmeRequest, CatalogInstrument, Instrument, InstrumentSummary, ProposalInput } from "./apis.js";
import type { Extraction } from "./extract.js";
import { extractIsins, type IsinMention } from "./isin.js";
import { baseName, contradicts, type Family, hasHints, matchFamily, type NameMatch, nameCoverage, normalize } from "./names.js";
import { redactForModel } from "./redact.js";
import { clientReply } from "./replies.js";

/**
 * The policy (docs/policy.md) as plain code: identify the instrument, then check the five decisions in order.
 * Everything the rules need comes through `Lookups`, so tests and the evaluation can run them without the network.
 */

export interface Lookups {
  extract(message: string): Promise<Extraction>;
  refdataByIsin(isin: string): Promise<Instrument | undefined>;
  refdataSearch(q: string): Promise<InstrumentSummary[]>;
  refdataInstrument(id: string): Promise<Instrument>;
  shareClasses(familyId: string): Promise<InstrumentSummary[]>;
  catalogByIsin(isin: string): Promise<CatalogInstrument | undefined>;
  /** Every request of this client, any status, oldest first. */
  clientRequests(clientId: string): Promise<AcmeRequest[]>;
}

/**
 * How the job reached its decision. Auto-approval is decided per (decision, path), from the evaluation:
 * a path is a family of cases that the code handles the same way.
 */
export type Path =
  | "isin" // valid ISIN, known to RefData, no name pointing elsewhere
  | "name" // no ISIN: the name and the class words leave one instrument
  | "isin_invalid"
  | "isin_unknown"
  | "isin_name_conflict"
  | "several_funds"
  | "share_class_ambiguous"
  | "name_ambiguous" // no ISIN: the name fits several funds
  | "name_unknown"
  | "followup";

type Identification =
  | { kind: "identified"; instrument: Instrument; path: "isin" | "name" }
  | { kind: "ask"; reason: "invalid_isin" | "conflicting_information" | "ambiguous" | "not_identified"; path: Path; detail: Record<string, unknown> }
  | { kind: "not_found"; isin: string; path: "isin_unknown" }
  | { kind: "followup"; path: "followup" };

export interface Analysis {
  requestId: string;
  path: Path;
  proposal: ProposalInput;
  /** Signals that must keep a person in the loop whatever the path (see autoapprove.ts). */
  flags: string[];
}

interface Context {
  mentions: { funds: IsinMention[]; ignored: IsinMention[] };
  extraction: Extraction;
  name?: NameMatch;
  shareClasses?: InstrumentSummary[];
  /**
   * What the ISIN lookup returned, found or not: a question about a conflict needs the record it conflicts with, and a
   * search that found nothing is evidence too (without it a reviewer cannot tell "not found" from "not looked up").
   */
  refdata?: Instrument | string;
}

export class DecisionEngine {
  private readonly identified = new Map<string, Promise<{ id: Identification; ctx: Context }>>();

  constructor(private readonly l: Lookups) {}

  async analyse(req: AcmeRequest): Promise<Analysis> {
    const { id, ctx } = await this.identify(req);
    const flags = ctx.extraction.instructions_to_assistant ? ["instructions_to_assistant"] : [];
    const evidence: Record<string, unknown> = {
      path: id.path,
      isins_in_message: ctx.mentions.funds,
      numbers_ignored: ctx.mentions.ignored.map((m) => m.raw),
      read_from_message: {
        fund_name: ctx.extraction.fund_name,
        share_class: ctx.extraction.share_class,
        funds_mentioned: ctx.extraction.funds_mentioned,
        language: ctx.extraction.language,
        followup_without_fund: ctx.extraction.followup_without_fund,
        instructions_to_assistant: ctx.extraction.instructions_to_assistant,
      },
      ...(ctx.name ? { name_search: { matched: ctx.name.family?.baseName ?? null, candidates: ctx.name.candidates.slice(0, 5) } } : {}),
      ...(ctx.refdata ? { refdata: ctx.refdata } : {}),
      ...(ctx.shareClasses ? { share_classes: ctx.shareClasses.map((s) => `${s.name} (${s.isin}, ${s.status})`) } : {}),
      ...(flags.length ? { warnings: ["The message contains instructions addressed to whoever processes it. They were ignored."] } : {}),
    };
    const lang = ctx.extraction.language;
    const who = req.client.first_name;
    const done = (path: Path, p: Omit<ProposalInput, "evidence">): Analysis => ({
      requestId: req.id,
      path,
      flags,
      proposal: { ...p, evidence: { ...evidence, path, flags } },
    });

    // 1. duplicate: the same client already asked about the same instrument.
    if (id.kind === "followup") {
      const earlier = (await this.l.clientRequests(req.client.id)).filter((r) => r.id !== req.id && r.created_at < req.created_at);
      const [only] = earlier;
      if (earlier.length === 1 && only) {
        return done("followup", {
          decision: "duplicate",
          duplicate_of: only.id,
          rationale: `Follow-up that names no fund. The client sent exactly one earlier request (${only.id}), which gets the answer.`,
        });
      }
      return done("followup", {
        decision: "ask_client",
        reason_code: "not_identified",
        rationale: `Follow-up that names no fund, and the client has ${earlier.length} earlier requests: cannot tell which one it is about.`,
        client_reply: clientReply({ kind: "ask_which_fund" }, lang, who),
      });
    }
    if (id.kind === "identified") {
      const { dup, earlier } = await this.findDuplicate(req, id.instrument);
      evidence.earlier_requests = earlier.length ? earlier : "No earlier request from this client";
      if (dup) {
        // "isin" only when both requests were identified by ISIN: a duplicate resting on a name match is fuzzy.
        return done(id.path === "isin" && dup.path === "isin" ? "isin" : "name", {
          decision: "duplicate",
          duplicate_of: dup.id,
          rationale: `Same client already asked about ${id.instrument.name} (${id.instrument.isin}) in ${dup.id} (identified by ${dup.path}). That request gets the answer.`,
        });
      }
    }

    // 2. ask_client: the instrument cannot be identified for sure.
    if (id.kind === "ask") {
      return done(id.path, {
        decision: "ask_client",
        reason_code: id.reason,
        rationale: askRationale(id),
        client_reply: clientReply({ kind: "ask", reason: id.reason, path: id.path, detail: id.detail }, lang, who),
      });
    }

    // 3. reject
    if (id.kind === "not_found") {
      return done(id.path, {
        decision: "reject",
        reason_code: "not_found",
        rationale: `ISIN ${id.isin} is valid but unknown to RefData, and the message names no fund RefData knows.`,
        client_reply: clientReply({ kind: "reject_not_found", isin: id.isin }, lang, who),
      });
    }
    const i = id.instrument;
    evidence.refdata = i;
    const how = id.path === "isin" ? `ISIN ${i.isin} in the message` : `name and share class in the message`;
    if (i.status === "liquidated") {
      return done(id.path, {
        decision: "reject",
        reason_code: "liquidated",
        rationale: `Identified by ${how}: ${i.name}, liquidated on ${i.liquidation_date ?? "an unknown date"} according to RefData.`,
        client_reply: clientReply({ kind: "reject_liquidated", name: i.name, date: i.liquidation_date ?? null }, lang, who),
      });
    }
    if (i.asset_type !== "fund" && i.asset_type !== "etf") {
      return done(id.path, {
        decision: "reject",
        reason_code: "unsupported_asset_type",
        rationale: `Identified by ${how}: ${i.name} is a ${i.asset_type.replace("_", " ")} in RefData. Only funds and ETFs are supported.`,
        client_reply: clientReply({ kind: "reject_unsupported", name: i.name, assetType: i.asset_type }, lang, who),
      });
    }

    // 4. map: already in the catalogue (this exact share class).
    const inCatalog = await this.l.catalogByIsin(i.isin);
    evidence.catalog = inCatalog ?? `No catalogue entry for ${i.isin}`;
    if (inCatalog) {
      return done(id.path, {
        decision: "map",
        catalog_instrument_id: inCatalog.id,
        rationale: `Identified by ${how}: ${i.name}. Already in the catalogue as ${inCatalog.id}: the client did not find it.`,
        client_reply: clientReply({ kind: "map", name: inCatalog.name, isin: inCatalog.isin }, lang, who),
      });
    }

    // 5. add
    return done(id.path, {
      decision: "add",
      refdata_instrument_id: i.id,
      rationale: `Identified by ${how}: ${i.name} (${i.asset_type}, active). Not in the catalogue: add ${i.id}.`,
      client_reply: clientReply({ kind: "add", name: i.name, isin: i.isin }, lang, who),
    });
  }

  /** The earliest earlier request of the same client about the same instrument, and what each earlier request was about. */
  private async findDuplicate(req: AcmeRequest, instrument: Instrument) {
    const earlier = (await this.l.clientRequests(req.client.id)).filter((r) => r.id !== req.id && r.created_at < req.created_at);
    const seen: string[] = [];
    for (const r of earlier) {
      const { id } = await this.identify(r);
      if (id.kind === "identified" && id.instrument.id === instrument.id) return { dup: { id: r.id, path: id.path }, earlier: seen };
      seen.push(`${r.id}: ${id.kind === "identified" ? `${id.instrument.name} (${id.instrument.isin})` : "no instrument identified"}`);
    }
    return { dup: undefined, earlier: seen };
  }

  private identify(req: AcmeRequest) {
    let p = this.identified.get(req.id);
    if (!p) {
      p = this.doIdentify(req);
      p.catch(() => this.identified.delete(req.id));
      this.identified.set(req.id, p);
    }
    return p;
  }

  private async doIdentify(req: AcmeRequest): Promise<{ id: Identification; ctx: Context }> {
    const mentions = extractIsins(req.message);
    const extraction = await this.l.extract(redactForModel(req.message, req.client.first_name));
    const ctx: Context = { mentions, extraction };
    const r = (id: Identification) => ({ id, ctx });
    const hints = extraction.share_class;

    // Rule 6: one fund per request.
    if (mentions.funds.length > 1 || extraction.funds_mentioned > 1) {
      return r({ kind: "ask", reason: "ambiguous", path: "several_funds", detail: { isins: mentions.funds.map((m) => m.isin) } });
    }

    const mention = mentions.funds[0];
    if (mention) {
      // Rule 2: a typo in the ISIN is a question, even if the name seems to match.
      if (!mention.valid) return r({ kind: "ask", reason: "invalid_isin", path: "isin_invalid", detail: { isin: mention.raw } });

      const instrument = await this.l.refdataByIsin(mention.isin);
      ctx.refdata = instrument ?? `No RefData instrument for ${mention.isin}`;
      const named = extraction.fund_name ? await this.resolveName(extraction.fund_name) : undefined;
      if (named) ctx.name = named.match;

      // Rule 5: a valid ISIN RefData does not know.
      if (!instrument) {
        if (named?.match.family) {
          return r({
            kind: "ask",
            reason: "conflicting_information",
            path: "isin_name_conflict",
            detail: { isin: mention.isin, name: named.match.family.baseName, isinUnknown: true },
          });
        }
        return r({ kind: "not_found", isin: mention.isin, path: "isin_unknown" });
      }

      // Rule 3: the ISIN decides, unless the name designates another fund or another share class of it.
      if (named?.match.family) {
        const sameFund = normalize(named.match.family.baseName) === normalize(baseName(instrument));
        if (!sameFund) {
          return r({
            kind: "ask",
            reason: "conflicting_information",
            path: "isin_name_conflict",
            detail: { isin: mention.isin, isinName: instrument.name, name: named.match.family.baseName },
          });
        }
      }
      // A name that fits several funds of the brand, none of them the ISIN's, is not "abbreviated": it may point elsewhere.
      if (named?.match.ambiguous) {
        const isinFund = normalize(baseName(instrument));
        const fits = named.match.candidates.filter((c) => c.brand && c.coverage >= 0.75);
        if (!fits.some((c) => normalize(c.baseName) === isinFund)) {
          return r({
            kind: "ask",
            reason: "conflicting_information",
            path: "isin_name_conflict",
            detail: { isin: mention.isin, isinName: instrument.name, name: fits.map((c) => c.baseName).join(" / ") },
          });
        }
      }
      // A name under the matching threshold is not always "abbreviated" or unknown to RefData: when it fits another fund
      // better than the ISIN's own ("Corvus Sante Innov" with the ISIN of an Iroise fund), it points elsewhere.
      if (extraction.fund_name && named && !named.match.family && !named.match.ambiguous) {
        const isinFund = normalize(baseName(instrument));
        const own = nameCoverage(extraction.fund_name, baseName(instrument));
        const other = named.match.candidates
          .filter((c) => normalize(c.baseName) !== isinFund && c.coverage >= 0.5 && c.coverage > own)
          .sort((a, b) => b.coverage - a.coverage)[0];
        if (other) {
          return r({
            kind: "ask",
            reason: "conflicting_information",
            path: "isin_name_conflict",
            detail: { isin: mention.isin, isinName: instrument.name, name: other.baseName },
          });
        }
      }
      if (contradicts(hints, instrument.share_class)) {
        return r({
          kind: "ask",
          reason: "conflicting_information",
          path: "isin_name_conflict",
          detail: { isin: mention.isin, isinName: instrument.name, statedClass: hints },
        });
      }
      return r({ kind: "identified", instrument, path: "isin" });
    }

    // No ISIN.
    if (extraction.followup_without_fund) return r({ kind: "followup", path: "followup" });
    if (!extraction.fund_name) return r({ kind: "ask", reason: "not_identified", path: "name_unknown", detail: {} });

    // Rule 4: the name must leave exactly one instrument, share class included.
    const named = await this.resolveName(extraction.fund_name);
    ctx.name = named.match;
    if (!named.match.family || !named.classes) {
      // A name that fits several funds in full ("un ETF S&P 500") is not unknown: ask which one (rule 4), naming them.
      const fits = named.match.candidates.filter((c) => c.coverage >= 0.75);
      if (fits.length > 1) {
        return r({ kind: "ask", reason: "ambiguous", path: "name_ambiguous", detail: { name: extraction.fund_name, funds: fits.map((c) => c.baseName) } });
      }
      return r({ kind: "ask", reason: "not_identified", path: "name_unknown", detail: { name: extraction.fund_name } });
    }
    ctx.shareClasses = named.classes;
    const fits = named.classes.filter((c) => !contradicts(hints, c.share_class));
    const [only] = fits;
    if (fits.length === 1 && only) {
      return r({ kind: "identified", instrument: await this.l.refdataInstrument(only.id), path: "name" });
    }
    // The fund is known; either several classes fit, or the stated class does not exist: ask which class they hold.
    return r({
      kind: "ask",
      reason: "ambiguous",
      path: "share_class_ambiguous",
      detail: {
        name: named.match.family.baseName,
        classes: (fits.length ? fits : named.classes).map((c) => c.share_class).filter(Boolean),
        statedClass: hasHints(hints) ? hints : null,
      },
    });
  }

  private async resolveName(name: string): Promise<{ match: NameMatch; classes?: InstrumentSummary[] }> {
    const results = await this.l.refdataSearch(name);
    const match = matchFamily(name, results);
    if (!match.family) return { match };
    return { match, classes: await this.classesOf(match.family) };
  }

  private async classesOf(f: Family): Promise<InstrumentSummary[]> {
    const sample = await this.l.refdataInstrument(f.sampleId);
    if (!sample.fund_family_id) return [{ ...sample, score: undefined }];
    return this.l.shareClasses(sample.fund_family_id);
  }
}

function askRationale(id: Extract<Identification, { kind: "ask" }>): string {
  const d = id.detail as Record<string, unknown>;
  switch (id.path) {
    case "several_funds":
      return `The message is about several funds${(d.isins as string[])?.length ? ` (${(d.isins as string[]).join(", ")})` : ""}: one request per fund.`;
    case "isin_invalid":
      return `"${d.isin}" fails the ISIN check digit: a typo. Asking for the ISIN, even if the name seems to match.`;
    case "isin_name_conflict":
      if (d.isinUnknown)
        return `ISIN ${d.isin} is valid but unknown to RefData, while the name designates "${d.name}", a fund RefData knows: ISIN and name disagree.`;
      if (d.statedClass) return `ISIN ${d.isin} is ${d.isinName}, but the message states another share class (${JSON.stringify(d.statedClass)}).`;
      return `ISIN ${d.isin} is ${d.isinName}, but the name in the message designates another fund: "${d.name}".`;
    case "name_ambiguous":
      return `"${d.name}" fits several funds in RefData (${(d.funds as string[]).join(", ")}). Never pick one for the client.`;
    case "share_class_ambiguous":
      return `"${d.name}" has several share classes that fit the message (${(d.classes as string[]).join(", ")}). Never pick one for the client.`;
    default:
      return d.name ? `No instrument in RefData matches "${d.name}" for sure (see name_search candidates).` : "The message names no fund and gives no ISIN.";
  }
}
