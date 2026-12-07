/**
 * Truth table for .claude/hooks/env-guard.mjs. A guard that silently stops matching is worse
 * than no guard - it reads as coverage. Each case: the Bash command, and whether it is denied.
 * The last test runs the hook as Claude Code does (stdin JSON -> stdout JSON).
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM hook without type declarations
import { decide } from "../env-guard.mjs";

const HOOK = fileURLToPath(new URL("../env-guard.mjs", import.meta.url));
const bash = (command: string) => ({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } });

const DENIED = [
  "cat .env",
  "cat ./.env",
  "grep ANTHROPIC .env",
  "source .env && npm run smoke",
  "head -1 /home/u/project/.env",
  "echo KEY=x >> .env",
  "cp .env.example .env",
  "cat .env.local",
  'less ".env"',
  "git add .env",
  "docker compose run --rm agent cat .env",
];

const ALLOWED = [
  "cat .env.example",
  "cp .env.example .env.dist",
  "cat .env.sample .env.template",
  "npm run smoke",
  "grep -r dotenv/config src",
  "cat .envrc",
  "make agent t='Run the daily KYC review.'",
  "ls -a",
];

describe("env-guard truth table", () => {
  it.each(DENIED)("denies %j", (command) => {
    expect(decide(bash(command))?.hookSpecificOutput.permissionDecision).toBe("deny");
  });

  it.each(ALLOWED)("stays silent on %j", (command) => {
    expect(decide(bash(command))).toBeNull();
  });

  it("ignores other tools and events (file tools are covered by permissions.deny)", () => {
    expect(decide({ hook_event_name: "PreToolUse", tool_name: "Read", tool_input: { file_path: ".env" } })).toBeNull();
    expect(decide({ ...bash("cat .env"), hook_event_name: "PostToolUse" })).toBeNull();
  });

  it("runs as a hook: stdin JSON in, deny decision out; silent on malformed input", () => {
    const run = (input: string) => execFileSync("node", [HOOK], { input, encoding: "utf8" });
    expect(JSON.parse(run(JSON.stringify(bash("cat .env")))).hookSpecificOutput.permissionDecision).toBe("deny");
    expect(run(JSON.stringify(bash("npm test")))).toBe("");
    expect(run("not json")).toBe("");
  });
});
