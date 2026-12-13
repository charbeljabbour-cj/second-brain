/**
 * Inngest Client Configuration
 *
 * Creates a typed Inngest client with all PKM event schemas.
 */

import { Inngest } from "inngest";

/**
 * Inngest client for the PKM system
 *
 * Use this client to:
 * - Send events via `inngest.send()`
 * - Create functions via `inngest.createFunction()`
 */
export const inngest = new Inngest({
	id: "my-second-brain",
	isDev: process.env["NODE_ENV"] !== "production" || process.env["INNGEST_DEV"] === "1",
});

/**
 * Type for the Inngest client
 */
export type InngestClient = typeof inngest;
