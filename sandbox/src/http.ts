import { appendFileSync, mkdirSync } from "node:fs";
import { createServer, type IncomingMessage, type Server } from "node:http";
import { join } from "node:path";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type Context = {
  method: string;
  path: string;
  params: Record<string, string>;
  query: URLSearchParams;
  headers: IncomingMessage["headers"];
  body: unknown;
  // Set by the service's `authenticate` hook, written to the call log.
  caller: string | null;
};

export type Reply = {
  status: number;
  body?: Json;
  text?: string;
  headers?: Record<string, string>;
};

export type Route = {
  method: string;
  pattern: string;
  handler: (ctx: Context) => Reply | Promise<Reply>;
};

export class HttpError extends Error {
  status: number;
  code: string;
  details: Json | undefined;
  headers: Record<string, string> | undefined;

  constructor(status: number, code: string, message: string, details?: Json, headers?: Record<string, string>) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
    this.headers = headers;
  }
}

export type ServiceOptions = {
  name: string;
  routes: Route[];
  logDir: string;
  // Runs before routing, after the body is parsed. Throw an HttpError to stop the request.
  authenticate?: (ctx: Context) => void;
  // Runs after authentication, for rate limiting, latency and failure injection.
  beforeHandler?: (ctx: Context) => Promise<void>;
};

const MAX_BODY_BYTES = 1_000_000;

function matchRoute(routes: Route[], method: string, path: string): { route: Route; params: Record<string, string> } | "method_not_allowed" | null {
  const segments = path.split("/").filter(Boolean);
  let pathMatched = false;
  for (const route of routes) {
    const patternSegments = route.pattern.split("/").filter(Boolean);
    if (patternSegments.length !== segments.length) continue;
    const params: Record<string, string> = {};
    const matches = patternSegments.every((part, i) => {
      if (part.startsWith(":")) {
        params[part.slice(1)] = decodeURIComponent(segments[i]);
        return true;
      }
      return part === segments[i];
    });
    if (!matches) continue;
    pathMatched = true;
    if (route.method === method) return { route, params };
  }
  return pathMatched ? "method_not_allowed" : null;
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, "payload_too_large", "Request body is larger than 1 MB");
    chunks.push(chunk);
  }
  if (size === 0) return undefined;
  const raw = Buffer.concat(chunks).toString("utf8");
  try {
    return JSON.parse(raw);
  } catch {
    throw new HttpError(400, "invalid_json", "Request body is not valid JSON");
  }
}

export function startService(options: ServiceOptions, port: number): Server {
  mkdirSync(options.logDir, { recursive: true });
  const logFile = join(options.logDir, `${options.name}.jsonl`);

  const server = createServer(async (req, res) => {
    const started = Date.now();
    const url = new URL(req.url ?? "/", "http://sandbox");
    const ctx: Context = {
      method: req.method ?? "GET",
      path: url.pathname,
      params: {},
      query: url.searchParams,
      headers: req.headers,
      body: undefined,
      caller: null,
    };

    let reply: Reply;
    try {
      ctx.body = await readBody(req);
      const match = matchRoute(options.routes, ctx.method, ctx.path);
      if (match === null) throw new HttpError(404, "not_found", `No route for ${ctx.method} ${ctx.path}`);
      if (match === "method_not_allowed") throw new HttpError(405, "method_not_allowed", `${ctx.method} is not allowed on ${ctx.path}`);
      ctx.params = match.params;
      // The API lives under /v1. Health, the specs and the read-only console need no credentials.
      if (match.route.pattern.startsWith("/v1/")) {
        options.authenticate?.(ctx);
        await options.beforeHandler?.(ctx);
      }
      reply = await match.route.handler(ctx);
    } catch (error) {
      if (error instanceof HttpError) {
        const body: { [key: string]: Json } = { code: error.code, message: error.message };
        if (error.details !== undefined) body.details = error.details;
        reply = { status: error.status, body: { error: body }, headers: error.headers };
      } else {
        console.error(error);
        reply = { status: 500, body: { error: { code: "internal_error", message: "Unexpected error" } } };
      }
    }

    const headers: Record<string, string> = { ...reply.headers };
    let payload = "";
    if (reply.text !== undefined) {
      payload = reply.text;
      headers["content-type"] ??= "text/plain; charset=utf-8";
    } else if (reply.body !== undefined) {
      payload = JSON.stringify(reply.body);
      headers["content-type"] = "application/json; charset=utf-8";
    }
    res.writeHead(reply.status, headers);
    res.end(payload);

    // Only API calls are logged: the logs show how the candidate's code uses the API, not who browsed the console.
    if (!ctx.path.startsWith("/v1/")) return;
    const entry: Record<string, unknown> = {
      ts: new Date(started).toISOString(),
      service: options.name,
      method: ctx.method,
      path: ctx.path,
      query: Object.fromEntries(ctx.query),
      status: reply.status,
      duration_ms: Date.now() - started,
      caller: ctx.caller,
      idempotency_key: req.headers["idempotency-key"] ?? null,
    };
    if (ctx.method !== "GET" && ctx.body !== undefined) entry.request_body = ctx.body;
    const errorCode = (reply.body as { error?: { code?: string } } | undefined)?.error?.code;
    if (errorCode) entry.error_code = errorCode;
    // The id a POST created or replayed, so that a later call on it (an approval) can be traced back to its request.
    const id = (reply.body as { id?: unknown } | undefined)?.id;
    if (ctx.method === "POST" && typeof id === "string") entry.response_id = id;
    appendFileSync(logFile, JSON.stringify(entry) + "\n");
  });

  server.listen(port, () => {
    console.log(`${options.name} listening on port ${port}, logging calls to ${logFile}`);
  });
  return server;
}

export function paginate<T>(items: T[], query: URLSearchParams, maxLimit: number): { data: T[]; next_cursor: string | null } {
  const rawLimit = query.get("limit");
  const limit = rawLimit === null ? maxLimit : Number(rawLimit);
  if (!Number.isInteger(limit) || limit < 1 || limit > maxLimit) {
    throw new HttpError(400, "invalid_limit", `limit must be an integer between 1 and ${maxLimit}`);
  }
  const cursor = query.get("cursor");
  let offset = 0;
  if (cursor !== null) {
    const decoded = Number(Buffer.from(cursor, "base64url").toString("utf8").replace(/^o:/, ""));
    if (!Number.isInteger(decoded) || decoded < 0) throw new HttpError(400, "invalid_cursor", "cursor is not valid");
    offset = decoded;
  }
  const data = items.slice(offset, offset + limit);
  const nextOffset = offset + limit;
  return {
    data,
    next_cursor: nextOffset < items.length ? Buffer.from(`o:${nextOffset}`).toString("base64url") : null,
  };
}

export function bearerToken(ctx: Context): string | null {
  const header = ctx.headers.authorization;
  if (typeof header !== "string") return null;
  const match = /^Bearer\s+(.+)$/i.exec(header.trim());
  return match ? match[1] : null;
}
