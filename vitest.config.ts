import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // `npm run test:coverage` (CI, pre-push): fails under these levels. Set just under the measured level;
    // entry points (job, review, lookups) and the HTTP clients are covered by the contract tests instead.
    coverage: {
      provider: "v8",
      include: ["src/**", "evals/score.ts", "evals/replies.ts"],
      exclude: ["src/job.ts", "src/review.ts", "src/lookups.ts", "src/apis.ts"],
      reporter: ["text-summary"],
      thresholds: { statements: 85, branches: 70, functions: 85, lines: 88 },
    },
    projects: [
      // No network, no key: `npm test`.
      // LOG_DIR: tests must never write fake events into logs/, which Acme reads.
      { test: { name: "unit", include: ["tests/**/*.test.ts", ".claude/hooks/tests/*.test.ts"], env: { LOG_DIR: ".cache/test-logs" } } },
      // Needs the sandbox up: `npm run test:e2e`.
      { test: { name: "e2e", include: ["tests/e2e/**/*.e2e.ts"], testTimeout: 60_000 } },
    ],
  },
});
