import type {
	DocumentBlock,
	DocumentParserInput,
	DocumentParserOptions,
	IDocumentParserClient,
} from "@my-second-brain/app/ports/document-parser";
import { err, ok } from "@my-second-brain/shared/result";
import type { ParseOptions } from "./reducto-client.ts";
import type { ReductoClient } from "./reducto-client.ts";
import type { ParseBlock } from "./schemas.ts";

const REDUCTO_PARSER_VERSION = "parse-v2";

function toReductoOptions(options?: DocumentParserOptions): ParseOptions | undefined {
	if (options === undefined) return undefined;
	return {
		...(options.chunkMode !== undefined && { chunkMode: options.chunkMode }),
		...(options.chunkSize !== undefined && { chunkSize: options.chunkSize }),
		...(options.embeddingOptimized !== undefined && {
			embeddingOptimized: options.embeddingOptimized,
		}),
		...(options.summarizeFigures !== undefined && {
			summarizeFigures: options.summarizeFigures,
		}),
		...(options.tableFormat !== undefined && { tableOutputFormat: options.tableFormat }),
		...(options.returnImages !== undefined && { returnImages: options.returnImages }),
		...(options.pageRange !== undefined && { pageRange: options.pageRange }),
	};
}

function normalizeBlock(block: ParseBlock): DocumentBlock {
	return {
		type: block.type,
		content: block.content,
		...(block.bbox !== undefined && { bbox: block.bbox }),
		...(block.image_url !== undefined && {
			image: { kind: "url" as const, url: block.image_url },
		}),
		...(block.confidence !== undefined && { confidence: block.confidence }),
	};
}

export class ReductoDocumentParser implements IDocumentParserClient {
	constructor(private readonly client: ReductoClient) {}

	async parse(input: DocumentParserInput, options?: DocumentParserOptions) {
		let providerInput: string;
		if (input.kind === "file") {
			const upload = await this.client.upload({
				data: Uint8Array.from(input.bytes),
				fileName: input.filename,
				contentType: input.contentType,
			});
			if (!upload.ok) {
				return err({
					code: upload.error.code,
					message: upload.error.message,
					retryable: upload.error.code !== "REDUCTO_AUTH_ERROR",
				});
			}
			providerInput = upload.value.fileId;
		} else {
			providerInput = input.url;
		}

		const parsed = await this.client.parse(providerInput, toReductoOptions(options));
		if (!parsed.ok) {
			return err({
				code: parsed.error.code,
				message: parsed.error.message,
				retryable: parsed.error.code !== "REDUCTO_AUTH_ERROR",
			});
		}

		return ok({
			provider: "reducto" as const,
			providerVersion: REDUCTO_PARSER_VERSION,
			jobId: parsed.value.jobId,
			durationSec: parsed.value.durationSec,
			pageCount: parsed.value.pageCount,
			chunks: parsed.value.chunks.map((chunk) => ({
				content: chunk.content,
				...(chunk.embed !== undefined && { embed: chunk.embed }),
				blocks: chunk.blocks.map(normalizeBlock),
			})),
		});
	}
}

export function createReductoDocumentParser(client: ReductoClient): IDocumentParserClient {
	return new ReductoDocumentParser(client);
}
