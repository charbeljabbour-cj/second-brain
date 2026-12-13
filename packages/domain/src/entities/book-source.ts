export const BOOK_SOURCE_FORMATS = ["epub", "pdf", "docx", "pptx"] as const;
export type BookSourceFormat = (typeof BOOK_SOURCE_FORMATS)[number];

export const BOOK_SOURCE_STATUSES = ["queued", "processing", "completed", "failed"] as const;
export type BookSourceStatus = (typeof BOOK_SOURCE_STATUSES)[number];

export interface BookSourceAttachment {
	readonly fileUrl: string;
	readonly fileName: string;
	readonly mimeType: string;
	readonly sizeBytes: number;
	readonly format: BookSourceFormat;
	readonly status: BookSourceStatus;
	readonly uploadedAt: string;
	readonly updatedAt: string;
	readonly processedAt: string | null;
	readonly error: string | null;
	readonly retryable?: boolean;
	readonly chapterCount: number | null;
	readonly wordCount: number | null;
}

export function getBookSourceAttachment(
	metadata: Record<string, unknown> | null | undefined,
): BookSourceAttachment | null {
	const source = metadata?.["bookSource"];
	if (typeof source !== "object" || source === null) return null;
	const record = source as Record<string, unknown>;

	const format = record["format"];
	const status = record["status"];
	if (
		typeof record["fileUrl"] !== "string" ||
		typeof record["fileName"] !== "string" ||
		typeof record["mimeType"] !== "string" ||
		typeof record["sizeBytes"] !== "number" ||
		!isBookSourceFormat(format) ||
		!isBookSourceStatus(status) ||
		typeof record["uploadedAt"] !== "string" ||
		typeof record["updatedAt"] !== "string"
	) {
		return null;
	}

	return {
		fileUrl: record["fileUrl"],
		fileName: record["fileName"],
		mimeType: record["mimeType"],
		sizeBytes: record["sizeBytes"],
		format,
		status,
		uploadedAt: record["uploadedAt"],
		updatedAt: record["updatedAt"],
		processedAt: typeof record["processedAt"] === "string" ? record["processedAt"] : null,
		error: typeof record["error"] === "string" ? record["error"] : null,
		...(typeof record["retryable"] === "boolean" && { retryable: record["retryable"] }),
		chapterCount: typeof record["chapterCount"] === "number" ? record["chapterCount"] : null,
		wordCount: typeof record["wordCount"] === "number" ? record["wordCount"] : null,
	};
}

export function withBookSourceAttachment(
	metadata: Record<string, unknown> | null | undefined,
	attachment: BookSourceAttachment,
): Record<string, unknown> {
	return {
		...(metadata ?? {}),
		bookSource: attachment,
		sourceCoverage: attachment.status === "completed" ? "full_book_source" : "highlights_only",
	};
}

export function updateBookSourceAttachment(
	metadata: Record<string, unknown> | null | undefined,
	update: Partial<
		Pick<
			BookSourceAttachment,
			"status" | "processedAt" | "error" | "retryable" | "chapterCount" | "wordCount"
		>
	>,
	now = new Date(),
): Record<string, unknown> | null {
	const current = getBookSourceAttachment(metadata);
	if (current === null) return null;
	return withBookSourceAttachment(metadata, {
		...current,
		...update,
		updatedAt: now.toISOString(),
	});
}

export function isBookSourceFormat(value: unknown): value is BookSourceFormat {
	return typeof value === "string" && BOOK_SOURCE_FORMATS.includes(value as BookSourceFormat);
}

function isBookSourceStatus(value: unknown): value is BookSourceStatus {
	return typeof value === "string" && BOOK_SOURCE_STATUSES.includes(value as BookSourceStatus);
}
