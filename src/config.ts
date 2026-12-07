import "dotenv/config";
import { z } from "zod";

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Client data travels over these URLs: HTTPS required, plain HTTP only on this machine (the sandbox). ADR 0007. */
const apiUrl = (fallback: string) =>
  z
    .string()
    .url()
    .default(fallback)
    .refine((u) => {
      if (!URL.canParse(u)) return true; // reported by .url()
      const url = new URL(u);
      return url.protocol === "https:" || (url.protocol === "http:" && LOCAL_HOSTS.has(url.hostname));
    }, "must use https:// (plain http:// is only allowed on localhost)");

const Env = z.object({
  ANTHROPIC_API_KEY: z.string().optional(),
  MODEL: z.string().default("claude-sonnet-5-5"),
  ACME_URL: apiUrl("http://localhost:4001"),
  REFDATA_URL: apiUrl("http://localhost:4002"),
  ACME_AGENT_TOKEN: z.string().default("acme-agent-token"),
  ACME_REVIEWER_TOKEN: z.string().default("acme-reviewer-token"),
  REFDATA_API_KEY: z.string().default("refdata-sandbox-key"),
  /** "on": approve the listed pairs. "shadow": approve nothing, count what would have been (ADR 0013). "off": kill switch. */
  AUTO_APPROVE: z.enum(["on", "shadow", "off"]).default("on"),
  REVIEW_PORT: z.coerce.number().int().positive().default(4010),
  CACHE_DIR: z.string().default(".cache"),
  LOG_DIR: z.string().default("logs"),
  /** Node accepts any certificate when this is "0": refuse to run rather than talk to an unverified server. */
  NODE_TLS_REJECT_UNAUTHORIZED: z
    .string()
    .optional()
    .refine((v) => v !== "0", 'TLS certificate verification is disabled ("0"): unset it'),
});

export type Config = z.infer<typeof Env>;

export function loadConfig(env: Record<string, string | undefined> = process.env): Config {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Invalid configuration:\n${issues}`);
  }
  return parsed.data;
}
