/**
 * API Service Inngest Client
 *
 * Send-only Inngest client for firing trigger events from the API service.
 * No functions are registered here — all function definitions live in the
 * workflows service. This client is used solely to enqueue events.
 */

import { createRequire } from "node:module";

const require = createRequire(import.meta.url);

type InngestSendPayload =
	| {
			name: string;
			data: Record<string, unknown>;
	  }
	| readonly {
			name: string;
			data: Record<string, unknown>;
	  }[];

interface SendOnlyInngest {
	send(payload: InngestSendPayload): Promise<unknown>;
}

let client: SendOnlyInngest | undefined;

function getInngest(): SendOnlyInngest {
	if (client !== undefined) {
		return client;
	}

	const { Inngest } = require("inngest") as typeof import("inngest");
	client = new Inngest({
		id: "my-second-brain-api",
		eventKey: process.env["INNGEST_EVENT_KEY"] ?? "local",
		isDev: process.env["NODE_ENV"] !== "production" || process.env["INNGEST_DEV"] === "1",
	}) as unknown as SendOnlyInngest;

	return client;
}

/**
 * Inngest client for the API service
 *
 * Uses a separate app ID so the Inngest dashboard can distinguish API-sourced
 * events from workflow-sourced events. The `eventKey` authenticates sends to
 * the Inngest event API (required in production; defaults to "local" for dev).
 */
export const inngest: SendOnlyInngest = {
	send(payload) {
		return getInngest().send(payload);
	},
};
