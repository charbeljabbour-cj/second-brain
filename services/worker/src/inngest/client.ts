/**
 * Inngest Client for Worker Service
 *
 * Shared client for all worker Inngest functions.
 */

import { Inngest } from "inngest";

// =============================================================================
// Client Configuration
// =============================================================================

/**
 * Inngest client for the worker service
 *
 * Uses the same event schemas as the workflows service to ensure type safety.
 */
export const inngest = new Inngest({
	id: "my-second-brain-worker",
	isDev: process.env["NODE_ENV"] !== "production" || process.env["INNGEST_DEV"] === "1",
});

export type WorkerInngest = typeof inngest;
