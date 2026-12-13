/**
 * Unit tests for domain enums.
 */

import { describe, expect, test } from "bun:test";
import {
	AUTO_APPLY_THRESHOLD,
	ConceptSource,
	ConfidenceLevel,
	ContentDraftVersionSource,
	DocCategory,
	DocLocation,
	DocStatus,
	EdgeType,
	HUMAN_REVIEW_THRESHOLD,
	Modality,
	PointType,
	ProposalStatus,
	SourceProfileClaimPolicy,
	SourceProfileCompleteness,
	SourceProfileOrigin,
	SourceProfileTrust,
	getConfidenceLevel,
} from "@my-second-brain/domain";

describe("Domain Enums", () => {
	describe("DocStatus", () => {
		test("should have all expected statuses", () => {
			expect(DocStatus.Queued).toBe("queued");
			expect(DocStatus.Proposing).toBe("proposing");
			expect(DocStatus.AwaitingApproval).toBe("awaiting_approval");
			expect(DocStatus.Committed).toBe("committed");
			expect(DocStatus.Skipped).toBe("skipped");
			expect(DocStatus.Error).toBe("error");
		});

		test("should have correct number of statuses", () => {
			expect(Object.keys(DocStatus)).toHaveLength(6);
		});
	});

	describe("DocCategory", () => {
		test("should have all expected categories", () => {
			expect(DocCategory.Article).toBe("article");
			expect(DocCategory.Email).toBe("email");
			expect(DocCategory.Rss).toBe("rss");
			expect(DocCategory.Pdf).toBe("pdf");
			expect(DocCategory.Tweet).toBe("tweet");
			expect(DocCategory.Video).toBe("video");
			expect(DocCategory.Podcast).toBe("podcast");
		});
	});

	describe("DocLocation", () => {
		test("should have all expected locations", () => {
			expect(DocLocation.New).toBe("new");
			expect(DocLocation.Later).toBe("later");
			expect(DocLocation.Shortlist).toBe("shortlist");
			expect(DocLocation.Archive).toBe("archive");
			expect(DocLocation.Feed).toBe("feed");
		});
	});

	describe("Modality", () => {
		test("should have all expected modality values", () => {
			expect(Modality.Text).toBe("text");
			expect(Modality.Audio).toBe("audio");
			expect(Modality.Image).toBe("image");
			expect(Modality.Video).toBe("video");
			expect(Modality.Document).toBe("document");
		});

		test("should have correct number of modalities", () => {
			expect(Object.keys(Modality)).toHaveLength(5);
		});
	});

	describe("ProposalStatus", () => {
		test("should have all expected statuses", () => {
			expect(ProposalStatus.Pending).toBe("pending");
			expect(ProposalStatus.Approved).toBe("approved");
			expect(ProposalStatus.Rejected).toBe("rejected");
			expect(ProposalStatus.Edited).toBe("edited");
		});
	});

	describe("PointType", () => {
		test("should have all expected point types", () => {
			expect(PointType.RawChunk).toBe("raw_chunk");
			expect(PointType.Highlight).toBe("highlight");
			expect(PointType.Summary).toBe("summary");
			expect(PointType.Concept).toBe("concept");
			expect(PointType.Figure).toBe("figure");
		});
	});

	describe("EdgeType", () => {
		test("should have all expected edge types", () => {
			expect(EdgeType.HasChunk).toBe("HAS_CHUNK");
			expect(EdgeType.HasHighlight).toBe("HAS_HIGHLIGHT");
			expect(EdgeType.Mentions).toBe("MENTIONS");
			expect(EdgeType.About).toBe("ABOUT");
			expect(EdgeType.RelatedTo).toBe("RELATED_TO");
			expect(EdgeType.Causes).toBe("CAUSES");
			expect(EdgeType.Contradicts).toBe("CONTRADICTS");
			expect(EdgeType.Supports).toBe("SUPPORTS");
		});
	});

	describe("ConceptSource", () => {
		test("should have all expected sources", () => {
			expect(ConceptSource.AiExtracted).toBe("ai_extracted");
			expect(ConceptSource.UserCreated).toBe("user_created");
			expect(ConceptSource.Merged).toBe("merged");
			expect(ConceptSource.Imported).toBe("imported");
		});
	});

	describe("ConfidenceLevel", () => {
		test("should have all expected levels", () => {
			expect(ConfidenceLevel.High).toBe("high");
			expect(ConfidenceLevel.Medium).toBe("medium");
			expect(ConfidenceLevel.Low).toBe("low");
			expect(ConfidenceLevel.VeryLow).toBe("very_low");
		});
	});

	describe("getConfidenceLevel", () => {
		test("should return High for scores >= 0.9", () => {
			expect(getConfidenceLevel(0.9)).toBe(ConfidenceLevel.High);
			expect(getConfidenceLevel(0.95)).toBe(ConfidenceLevel.High);
			expect(getConfidenceLevel(1.0)).toBe(ConfidenceLevel.High);
		});

		test("should return Medium for scores 0.75-0.89", () => {
			expect(getConfidenceLevel(0.75)).toBe(ConfidenceLevel.Medium);
			expect(getConfidenceLevel(0.8)).toBe(ConfidenceLevel.Medium);
			expect(getConfidenceLevel(0.89)).toBe(ConfidenceLevel.Medium);
		});

		test("should return Low for scores 0.5-0.74", () => {
			expect(getConfidenceLevel(0.5)).toBe(ConfidenceLevel.Low);
			expect(getConfidenceLevel(0.6)).toBe(ConfidenceLevel.Low);
			expect(getConfidenceLevel(0.74)).toBe(ConfidenceLevel.Low);
		});

		test("should return VeryLow for scores < 0.5", () => {
			expect(getConfidenceLevel(0.49)).toBe(ConfidenceLevel.VeryLow);
			expect(getConfidenceLevel(0.3)).toBe(ConfidenceLevel.VeryLow);
			expect(getConfidenceLevel(0)).toBe(ConfidenceLevel.VeryLow);
		});
	});

	describe("Thresholds", () => {
		test("should have correct AUTO_APPLY_THRESHOLD", () => {
			expect(AUTO_APPLY_THRESHOLD).toBe(0.75);
		});

		test("should have correct HUMAN_REVIEW_THRESHOLD", () => {
			expect(HUMAN_REVIEW_THRESHOLD).toBe(0.75);
		});
	});

	describe("Source Profile enums", () => {
		test("should have approved completeness values", () => {
			expect(Object.values(SourceProfileCompleteness)).toEqual([
				"complete",
				"partial",
				"transcript_only",
				"metadata_only",
				"missing_source",
				"unknown",
			]);
		});

		test("should distinguish required origins", () => {
			expect(SourceProfileOrigin.Reader).toBe("reader");
			expect(SourceProfileOrigin.Readwise).toBe("readwise");
			expect(SourceProfileOrigin.Upload).toBe("upload");
			expect(SourceProfileOrigin.Url).toBe("url");
			expect(SourceProfileOrigin.Podcast).toBe("podcast");
			expect(SourceProfileOrigin.Video).toBe("video");
			expect(SourceProfileOrigin.BookHighlights).toBe("book_highlights");
			expect(SourceProfileOrigin.ChatGptToReadwise).toBe("chatgpt_to_readwise");
			expect(SourceProfileOrigin.FutureConnector).toBe("future_connector");
		});

		test("should expose trust and claim policy states", () => {
			expect(SourceProfileTrust.HighIntent).toBe("high_intent");
			expect(SourceProfileClaimPolicy.FullSynthesis).toBe("full_synthesis");
			expect(SourceProfileClaimPolicy.LimitedSynthesis).toBe("limited_synthesis");
			expect(SourceProfileClaimPolicy.MetadataOnly).toBe("metadata_only");
			expect(SourceProfileClaimPolicy.NoClaims).toBe("no_claims");
		});
	});

	describe("Content Draft version source", () => {
		test("should expose generated, edited, and regenerated sources", () => {
			expect(Object.values(ContentDraftVersionSource)).toEqual([
				"generated",
				"edited",
				"regenerated",
			]);
		});
	});
});
