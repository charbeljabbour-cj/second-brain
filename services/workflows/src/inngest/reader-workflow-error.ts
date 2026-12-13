import type { IngestError, ReaderError } from "@my-second-brain/app";
import { NonRetriableError, RetryAfterError } from "inngest";

type ReaderWorkflowError = IngestError | ReaderError;

export function toReaderWorkflowError(error: ReaderWorkflowError, prefix?: string): Error {
	const message = prefix === undefined ? error.message : `${prefix}: ${error.message}`;
	if (error.code === "READER_RATE_LIMIT") {
		return new RetryAfterError(message, error.retryAfterMs ?? 3_100);
	}
	if (error.code === "READER_AUTH_ERROR" || error.code === "INGEST_VALIDATION_ERROR") {
		return new NonRetriableError(message);
	}
	return new Error(message);
}
