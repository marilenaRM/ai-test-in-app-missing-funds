/**
 * Review screen for operations: pending proposals with what a reviewer needs to decide in a few seconds.
 *
 *   npm run review   -> http://localhost:4010
 *
 * Approve and reject call the Acme API with the reviewer token, server side: the token never reaches the browser.
 */
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { Acme } from "./apis.js";
import { loadConfig } from "./config.js";
import { reviewHandler } from "./review-server.js";

const cfg = loadConfig();
// Localhost only: there is no login yet (see README, before production).
createServer(reviewHandler(new Acme(cfg), randomBytes(16).toString("hex"), cfg.AUTO_APPROVE === "shadow")).listen(cfg.REVIEW_PORT, "127.0.0.1", () =>
  console.log(`Review screen on http://localhost:${cfg.REVIEW_PORT}`),
);
