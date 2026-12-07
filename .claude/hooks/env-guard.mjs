#!/usr/bin/env node
/**
 * PreToolUse(Bash) guard for AGENTS.md "NEVER read, print, edit or commit .env".
 *
 * File tools (Read, Edit, Write, Grep...) are covered by `permissions.deny` in
 * .claude/settings.json. Permission rules cannot see inside a shell command, so this hook
 * covers the mechanical subset left: a Bash command that names `.env` (or `.env.<suffix>`)
 * as a path. `.env.example`, `.env.dist`, `.env.sample` and `.env.template` stay allowed.
 * What stays with the reviewer: a command that reaches the file without naming it
 * (`cat $(ls -a | grep env)`) - no script can decide that from the command text alone.
 *
 * Contract: JSON payload on stdin; prints a `deny` decision or nothing.
 * Exits silently on malformed input: a broken guard must not stop the session.
 * Truth table: .claude/hooks/tests/env-guard.test.ts (part of `npm run check`).
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const TEMPLATES = new Set(["example", "dist", "sample", "template"]);
// `.env` or `.env.<suffix>` as a path token: preceded by start, a separator or a `/`,
// followed by end or a separator. `dotenv/config` and `.envrc` do not match.
const ENV_PATH = /(?:^|[\s'"=/<>|;&(:])\.env(?:\.([\w-]+))?(?=$|[\s'"|;&)<>])/g;

export function decide(payload) {
  if (payload?.hook_event_name !== "PreToolUse" || payload.tool_name !== "Bash") return null;
  const command = String(payload.tool_input?.command ?? "");
  for (const m of command.matchAll(ENV_PATH)) {
    if (m[1] && TEMPLATES.has(m[1])) continue;
    return {
      hookSpecificOutput: {
        hookEventName: "PreToolUse",
        permissionDecision: "deny",
        permissionDecisionReason:
          "project rule (AGENTS.md, What We Will Not Accept): .env holds the user's API key - never read, print, edit or commit it. Use .env.example.",
      },
    };
  }
  return null;
}

// pathToFileURL, not `file://${path}`: a path with accents ("Téléchargements") is percent-encoded in the URL.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const decision = decide(JSON.parse(readFileSync(0, "utf8")));
    if (decision) process.stdout.write(JSON.stringify(decision));
  } catch {
    // silent by contract
  }
}
