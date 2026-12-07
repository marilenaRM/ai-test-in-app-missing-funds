#!/usr/bin/env node
/**
 * PreToolUse(Bash) guard for AGENTS.md "never commit with --no-verify" (ADR 0010).
 *
 * The git hooks in .githooks/ run `npm run check` before commit and `npm run ci` before push
 * (ADR 0010). A human can always bypass them; an AI agent must not. This hook denies the
 * Bash commands that would skip or disable them:
 *   - any git command with --no-verify, and `git commit -n` (short form, also grouped: -an)
 *   - changing or unsetting core.hooksPath (git config, git -c), except the exact setter
 *     `git config core.hooksPath .githooks` that `npm install` runs (prepare script)
 *   - HUSKY=0 / SKIP= style environment switches
 *   - writing, moving, deleting or un-executing files under .githooks/ (reading is fine)
 * File tools (Edit, Write) on .githooks/ are covered by `permissions.deny`.
 * What stays with the reviewer, and with the CI and the protected main branch: a bypass
 * through a command that does not name these flags or paths.
 *
 * Contract: JSON payload on stdin; prints a `deny` decision or nothing. Silent on bad input.
 * Truth table: .claude/hooks/tests/git-guard.test.ts (part of `npm run check`).
 */
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

// One shell segment at a time, so a flag in one command does not taint the next.
// Quoted text (commit messages) is blanked first, so `-m "add the -n flag"` is not a flag.
const segments = (command) =>
  command
    .replace(/"(?:[^"\\]|\\.)*"|'[^']*'/g, '""')
    .split(/&&|\|\||;|\|/)
    .map((s) => s.trim());

const RULES = [
  [/\bgit\b.*\s--no-verify\b/, "--no-verify skips the pre-commit / pre-push checks"],
  [/\bgit\b.*\bcommit\b.*\s-[a-zA-Z]*n[a-zA-Z]*(\s|$)/, "git commit -n is --no-verify"],
  [/\bgit\b.*\bconfig\b.*(--unset(-all)?\s+core\.hooksPath|\bcore\.hooksPath\s+(?!\.githooks\s*$)\S)/i, "core.hooksPath must stay .githooks"],
  [/\bgit\b.*\s-c\s+core\.hooksPath=/i, "git -c core.hooksPath=... disables the project hooks"],
  [/(^|\s)(HUSKY=0|SKIP=\S+|GIT_HOOKS_DISABLED=\S+)(\s|$)/, "hook-disabling environment variable"],
  [/\b(rm|mv|cp|ln|chmod|chown|truncate|tee)\b.*\.githooks\//, "changing .githooks/ disables the checks"],
  [/\bsed\b.*\s-i\b.*\.githooks\/|>\s*\.?\/?\.githooks\//, "changing .githooks/ disables the checks"],
];

export function decide(payload) {
  if (payload?.hook_event_name !== "PreToolUse" || payload.tool_name !== "Bash") return null;
  for (const segment of segments(String(payload.tool_input?.command ?? ""))) {
    const hit = RULES.find(([re]) => re.test(segment));
    if (hit) {
      return {
        hookSpecificOutput: {
          hookEventName: "PreToolUse",
          permissionDecision: "deny",
          permissionDecisionReason: `project rule (AGENTS.md, ADR 0010): ${hit[1]}. Fix what the check reports instead of skipping it.`,
        },
      };
    }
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
