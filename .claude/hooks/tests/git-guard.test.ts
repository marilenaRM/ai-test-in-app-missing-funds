/**
 * Truth table for .claude/hooks/git-guard.mjs (ADR 0010). Each case: a Bash command and
 * whether the guard denies it. The last test runs the hook as Claude Code does.
 */
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain ESM hook without type declarations
import { decide } from "../git-guard.mjs";

const HOOK = fileURLToPath(new URL("../git-guard.mjs", import.meta.url));
const bash = (command: string) => ({ hook_event_name: "PreToolUse", tool_name: "Bash", tool_input: { command } });

const DENIED = [
  'git commit --no-verify -m "wip"',
  'git commit -n -m "wip"',
  'git commit -anm "wip"',
  "git push --no-verify origin feat/x",
  "git merge --no-verify feat/x",
  "git config core.hooksPath /dev/null",
  "git config --unset core.hooksPath",
  "git config core.hooksPath .git/hooks",
  'git -c core.hooksPath=/dev/null commit -m "x"',
  'HUSKY=0 git commit -m "x"',
  'SKIP=all git commit -m "x"',
  "rm .githooks/pre-commit",
  "chmod -x .githooks/pre-push",
  "mv .githooks/pre-commit /tmp/",
  "echo exit 0 > .githooks/pre-commit",
  "sed -i 's/make check/true/' .githooks/pre-commit",
  'npm test && git commit --no-verify -m "x"',
];

const ALLOWED = [
  'git commit -m "feat: add the -n flag to the CLI"',
  'git commit -am "fix"',
  "git push origin feat/x",
  "git push -n origin feat/x", // -n is --dry-run for push
  "git config core.hooksPath .githooks",
  "git config core.hooksPath",
  "cat .githooks/pre-commit",
  "ls -l .githooks/",
  "make hooks",
  "npm install",
  "git log --oneline",
];

describe("git-guard truth table", () => {
  it.each(DENIED)("denies %j", (command) => {
    expect(decide(bash(command))?.hookSpecificOutput.permissionDecision).toBe("deny");
  });

  it.each(ALLOWED)("stays silent on %j", (command) => {
    expect(decide(bash(command))).toBeNull();
  });

  it("ignores other tools and events", () => {
    expect(decide({ hook_event_name: "PreToolUse", tool_name: "Edit", tool_input: { file_path: ".githooks/pre-commit" } })).toBeNull();
    expect(decide({ ...bash("git commit --no-verify"), hook_event_name: "PostToolUse" })).toBeNull();
  });

  it("runs as a hook: stdin JSON in, deny decision out; silent on malformed input", () => {
    const run = (input: string) => execFileSync("node", [HOOK], { input, encoding: "utf8" });
    expect(JSON.parse(run(JSON.stringify(bash("git commit --no-verify")))).hookSpecificOutput.permissionDecision).toBe("deny");
    expect(run(JSON.stringify(bash("git status")))).toBe("");
    expect(run("not json")).toBe("");
  });
});
