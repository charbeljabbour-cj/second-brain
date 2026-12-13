import { describe, expect, mock, test } from "bun:test";
import { err, ok } from "@my-second-brain/shared";
import {
	type AudioProcessDeps,
	executeProcessAudioWithDeps,
} from "../inngest/functions/process-audio.ts";

const transcription = {
	transcript: "Speaker 0: This is the complete episode transcript.",
	confidence: 0.98,
	durationSec: 3600,
	speakerCount: 2,
	language: "en",
	segments: [
		{
			start: 0,
			end: 12,
			text: "This is the complete episode transcript.",
			speaker: "Speaker 0",
		},
	],
	model: "nova-3",
	requestId: "request-1",
} as const;

describe("executeProcessAudioWithDeps", () => {
	test("preserves Snipd material and records a full transcript for the generic text pipeline", async () => {
		const updateModalityMetadata = mock(() => Promise.resolve(ok(undefined)));
		const deps = createDeps(updateModalityMetadata);

		const result = await executeProcessAudioWithDeps(
			{
				documentId: "readwise_book_62120070",
				audioUrl: "https://cdn.example.com/episode.mp3",
				contentType: "audio/mpeg",
				force: true,
				correlationId: "correlation-1",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		expect(deps.transcriptionClient.transcribeUrl).toHaveBeenCalledTimes(1);
		expect(updateModalityMetadata).toHaveBeenCalledWith(
			"readwise_book_62120070",
			"audio",
			expect.objectContaining({
				sourceCoverage: "full_transcript",
				transcriptCoverage: "full",
				sourceAudioUrl: "https://cdn.example.com/episode.mp3",
				readwiseHighlights: [{ id: "user-highlight-1" }],
			}),
			expect.stringContaining(
				"Snipd AI summary and user highlights.\n\n## Full episode transcript\n\nSpeaker 0",
			),
		);
	});

	test("replaces a previous full transcript instead of appending a duplicate section", async () => {
		let mergedContent = "";
		const updateModalityMetadata: AudioProcessDeps["documentRepo"]["updateModalityMetadata"] = mock(
			(_documentId, _modality, _metadata, content) => {
				mergedContent = content;
				return Promise.resolve(ok(undefined));
			},
		);
		const deps = createDeps(updateModalityMetadata, {
			content: "Snipd material.\n\n## Full episode transcript\n\nOld transcript.",
			modalityMetadata: { transcriptCoverage: "full" },
		});

		await executeProcessAudioWithDeps(
			{
				documentId: "readwise_book_62120070",
				audioUrl: "https://cdn.example.com/episode.mp3",
				contentType: "audio/mpeg",
				force: true,
				correlationId: "correlation-1",
			},
			deps,
		);

		expect(mergedContent.match(/## Full episode transcript/g)).toHaveLength(1);
		expect(mergedContent).not.toContain("Old transcript.");
	});

	test("reuses a stored full transcript without calling Deepgram", async () => {
		const updateModalityMetadata = mock(() => Promise.resolve(ok(undefined)));
		const deps = createDeps(updateModalityMetadata, {
			content: "Snipd material.\n\n## Full episode transcript\n\nStored transcript.",
			modalityMetadata: {
				transcriptCoverage: "full",
				transcriptProvider: "snipd",
				durationSec: 120,
				speakerCount: 2,
				language: "en",
			},
		});

		const result = await executeProcessAudioWithDeps(
			{
				documentId: "readwise_book_62120070",
				audioUrl: "https://share.snipd.com/episode/not-an-audio-file",
				contentType: "audio/mpeg",
				correlationId: "correlation-1",
			},
			deps,
		);

		expect(result.ok).toBe(true);
		expect(deps.transcriptionClient.transcribeUrl).not.toHaveBeenCalled();
		expect(updateModalityMetadata).not.toHaveBeenCalled();
	});

	test("does not call Deepgram when the source document cannot be loaded", async () => {
		const baseDeps = createDeps(mock(() => Promise.resolve(ok(undefined))));
		const deps: AudioProcessDeps = {
			...baseDeps,
			documentRepo: {
				...baseDeps.documentRepo,
				findById: mock(() => Promise.resolve(err({ code: "NOT_FOUND", message: "missing" }))),
			},
		};

		const result = await executeProcessAudioWithDeps(
			{
				documentId: "missing",
				audioUrl: "https://cdn.example.com/episode.mp3",
				contentType: "audio/mpeg",
				correlationId: "correlation-1",
			},
			deps,
		);

		expect(result.ok).toBe(false);
		expect(deps.transcriptionClient.transcribeUrl).not.toHaveBeenCalled();
	});

	test("returns a transcription error when Deepgram fails", async () => {
		const baseDeps = createDeps(mock(() => Promise.resolve(ok(undefined))));
		const deps: AudioProcessDeps = {
			...baseDeps,
			transcriptionClient: {
				...baseDeps.transcriptionClient,
				transcribeUrl: mock(() =>
					Promise.resolve(err({ code: "DEEPGRAM_ERROR", message: "Audio is unavailable" })),
				),
			},
		};

		const result = await executeProcessAudioWithDeps(
			{
				documentId: "readwise_book_62120070",
				audioUrl: "https://cdn.example.com/episode.mp3",
				contentType: "audio/mpeg",
				correlationId: "correlation-1",
			},
			deps,
		);

		expect(result).toEqual(
			err({
				code: "TRANSCRIPTION_ERROR",
				message: "Transcription failed for readwise_book_62120070: Audio is unavailable",
			}),
		);
	});

	test("rejects an empty Deepgram transcript without updating the document", async () => {
		const updateModalityMetadata = mock(() => Promise.resolve(ok(undefined)));
		const baseDeps = createDeps(updateModalityMetadata);
		const deps: AudioProcessDeps = {
			...baseDeps,
			transcriptionClient: {
				...baseDeps.transcriptionClient,
				transcribeUrl: mock(() =>
					Promise.resolve(ok({ ...transcription, transcript: "", segments: [] })),
				),
			},
		};

		const result = await executeProcessAudioWithDeps(
			{
				documentId: "readwise_book_62120070",
				audioUrl: "https://cdn.example.com/episode.mp3",
				contentType: "audio/mpeg",
				correlationId: "correlation-1",
			},
			deps,
		);

		expect(result).toEqual(
			err({
				code: "TRANSCRIPTION_ERROR",
				message: "No transcript content produced for readwise_book_62120070",
			}),
		);
		expect(updateModalityMetadata).not.toHaveBeenCalled();
	});

	test("returns a database error when the merged transcript cannot be stored", async () => {
		const deps = createDeps(
			mock(() => Promise.resolve(err({ code: "DATABASE_ERROR", message: "Postgres unavailable" }))),
		);

		const result = await executeProcessAudioWithDeps(
			{
				documentId: "readwise_book_62120070",
				audioUrl: "https://cdn.example.com/episode.mp3",
				contentType: "audio/mpeg",
				correlationId: "correlation-1",
			},
			deps,
		);

		expect(result).toEqual(
			err({
				code: "INGEST_DB_ERROR",
				message:
					"Failed to update document metadata for readwise_book_62120070: Postgres unavailable",
			}),
		);
	});
});

function createDeps(
	updateModalityMetadata: AudioProcessDeps["documentRepo"]["updateModalityMetadata"],
	document: {
		readonly content: string | null;
		readonly modalityMetadata: Record<string, unknown> | null;
	} = {
		content: "Snipd AI summary and user highlights.",
		modalityMetadata: {
			readwiseHighlights: [{ id: "user-highlight-1" }],
			sourceFeedUrl: "https://feeds.example.com/show.xml",
		},
	},
): AudioProcessDeps {
	return {
		transcriptionClient: {
			transcribeUrl: mock(() => Promise.resolve(ok(transcription))),
			getModel: () => "nova-3",
		},
		documentRepo: {
			findById: mock(() => Promise.resolve(ok(document))),
			updateModalityMetadata,
		},
	};
}
