import type { z } from "zod";

/**
 * Small, boring HTTP client for the sandbox APIs.
 *
 * - timeout on every request (AbortSignal)
 * - retries only what is retryable: network errors, 408, 429, 5xx
 * - exponential backoff with jitter, honours Retry-After
 * - never retries a 4xx: that is a bug in our request, not a transient failure
 * - writes can carry an Idempotency-Key so a retried POST is safe (Acme honours it)
 */

export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly method: string,
    readonly url: string,
    readonly body: unknown,
  ) {
    super(`${method} ${url} -> ${status}`);
    this.name = "HttpError";
  }
  get retryable(): boolean {
    return this.status === 408 || this.status === 429 || this.status >= 500;
  }
}

export interface HttpClientOptions {
  baseUrl: string;
  timeoutMs?: number;
  maxRetries?: number;
  /** Base delay for backoff; tests set it to 0. */
  backoffMs?: number;
  headers?: Record<string, string>;
  fetchImpl?: typeof fetch;
  onAttempt?: (info: { method: string; url: string; attempt: number; status?: number; error?: string; ms: number }) => void;
}

export interface RequestOptions {
  query?: Record<string, string | number | boolean | undefined>;
  body?: unknown;
  idempotencyKey?: string;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export class HttpClient {
  private readonly timeoutMs: number;
  private readonly maxRetries: number;
  private readonly backoffMs: number;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly opts: HttpClientOptions) {
    this.timeoutMs = opts.timeoutMs ?? 10_000;
    this.maxRetries = opts.maxRetries ?? 3;
    this.backoffMs = opts.backoffMs ?? 300;
    this.fetchImpl = opts.fetchImpl ?? fetch;
  }

  get<T = unknown>(path: string, o: RequestOptions = {}) {
    return this.request<T>("GET", path, o);
  }
  post<T = unknown>(path: string, o: RequestOptions = {}) {
    return this.request<T>("POST", path, o);
  }

  async request<T>(method: string, path: string, o: RequestOptions = {}): Promise<T> {
    const url = new URL(path, this.opts.baseUrl);
    for (const [k, v] of Object.entries(o.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));

    const headers: Record<string, string> = { accept: "application/json", ...this.opts.headers };
    if (o.body !== undefined) headers["content-type"] = "application/json";
    if (o.idempotencyKey) headers["idempotency-key"] = o.idempotencyKey;

    let lastError: unknown;
    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      const started = Date.now();
      try {
        const res = await this.fetchImpl(url, {
          method,
          headers,
          body: o.body === undefined ? undefined : JSON.stringify(o.body),
          signal: AbortSignal.timeout(this.timeoutMs),
        });
        const text = await res.text();
        const data = text ? safeJson(text) : null;
        this.opts.onAttempt?.({ method, url: url.toString(), attempt, status: res.status, ms: Date.now() - started });
        if (res.ok) return data as T;

        const err = new HttpError(res.status, method, url.toString(), data);
        if (!err.retryable || attempt === this.maxRetries) throw err;
        lastError = err;
        await sleep(this.delay(attempt, res.headers.get("retry-after")));
      } catch (e) {
        if (e instanceof HttpError) throw e;
        // network error or timeout: retryable
        const msg = e instanceof Error ? e.message : String(e);
        this.opts.onAttempt?.({ method, url: url.toString(), attempt, error: msg, ms: Date.now() - started });
        lastError = e;
        if (attempt === this.maxRetries) break;
        await sleep(this.delay(attempt, null));
      }
    }
    throw lastError instanceof Error ? lastError : new Error(String(lastError));
  }

  private delay(attempt: number, retryAfter: string | null): number {
    const ra = retryAfter ? Number(retryAfter) : NaN;
    if (Number.isFinite(ra)) return Math.min(ra * 1000, 10_000);
    const base = this.backoffMs * 2 ** attempt;
    return base + Math.random() * this.backoffMs;
  }
}

/**
 * Validates an API response against the shape the tools rely on.
 * API data is external input: a missing or mistyped field fails loudly here,
 * with the path of the field, instead of flowing silently to the model.
 */
export function parseResponse<S extends z.ZodType>(schema: S, data: unknown, what: string): z.infer<S> {
  const parsed = schema.safeParse(data);
  if (parsed.success) return parsed.data;
  const issues = parsed.error.issues.map((i) => `${i.path.map(String).join(".") || "(root)"}: ${i.message}`).join("; ");
  throw new Error(`Unexpected ${what} response: ${issues}`);
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}
