import { join } from "node:path";
import { loadDataset } from "./data.ts";
import { acmeService } from "./acme.ts";
import { startService } from "./http.ts";
import { refdataService } from "./refdata.ts";

const service = process.env.SERVICE;
const port = Number(process.env.PORT ?? 8080);
const datasetDir = process.env.DATASET_DIR ?? "/data";
const logDir = process.env.LOG_DIR ?? "/logs";
const openapiDir = process.env.OPENAPI_DIR ?? join(import.meta.dirname, "..", "openapi");

const dataset = loadDataset(datasetDir);

if (service === "refdata") {
  startService(
    refdataService(dataset.instruments, {
      apiKey: process.env.REFDATA_API_KEY ?? "refdata-sandbox-key",
      logDir,
      openapiPath: join(openapiDir, "refdata.yaml"),
      chaos: process.env.REFDATA_CHAOS !== "off",
      // A new sequence of failures at each start, unless pinned.
      chaosSeed: process.env.REFDATA_CHAOS_SEED ?? String(Date.now()),
      acmeConsoleUrl: process.env.ACME_CONSOLE_URL ?? "http://localhost:4001",
    }),
    port,
  );
} else if (service === "acme") {
  startService(
    acmeService(dataset, {
      agentToken: process.env.ACME_AGENT_TOKEN ?? "acme-agent-token",
      reviewerToken: process.env.ACME_REVIEWER_TOKEN ?? "acme-reviewer-token",
      logDir,
      openapiPath: join(openapiDir, "acme.yaml"),
      refdataConsoleUrl: process.env.REFDATA_CONSOLE_URL ?? "http://localhost:4002",
    }),
    port,
  );
} else {
  console.error("Set SERVICE to refdata or acme");
  process.exit(1);
}
