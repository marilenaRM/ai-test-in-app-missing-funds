import { appendFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";

/** One JSON line per event in logs/, next to the sandbox's own logs. No message text, no names. */
export function log(event: string, data: Record<string, unknown> = {}) {
  const at = new Date().toISOString();
  const dir = process.env.LOG_DIR ?? "logs";
  mkdirSync(dir, { recursive: true });
  appendFileSync(join(dir, `agent-${at.slice(0, 10)}.jsonl`), `${JSON.stringify({ at, event, ...data })}\n`);
}
