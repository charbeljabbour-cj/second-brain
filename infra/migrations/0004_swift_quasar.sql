CREATE TYPE "public"."source_profile_claim_policy" AS ENUM('full_synthesis', 'limited_synthesis', 'metadata_only', 'no_claims', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."source_profile_completeness" AS ENUM('complete', 'partial', 'transcript_only', 'metadata_only', 'missing_source', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."source_profile_origin" AS ENUM('reader', 'readwise', 'upload', 'url', 'podcast', 'video', 'book_highlights', 'chatgpt_to_readwise', 'future_connector', 'unknown');--> statement-breakpoint
CREATE TYPE "public"."source_profile_trust" AS ENUM('high_intent', 'standard', 'limited', 'unknown');--> statement-breakpoint
CREATE TABLE "source_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" varchar(255) NOT NULL,
	"origin" "source_profile_origin" NOT NULL,
	"completeness" "source_profile_completeness" NOT NULL,
	"trust" "source_profile_trust" NOT NULL,
	"claim_policy" "source_profile_claim_policy" NOT NULL,
	"available_material" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"missing_material" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"high_intent_signal" boolean DEFAULT false NOT NULL,
	"private_sensitive" boolean DEFAULT false NOT NULL,
	"processing_policy" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "source_profiles" ADD CONSTRAINT "source_profiles_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "source_profiles_document_id_idx" ON "source_profiles" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "source_profiles_origin_idx" ON "source_profiles" USING btree ("origin");--> statement-breakpoint
CREATE INDEX "source_profiles_completeness_idx" ON "source_profiles" USING btree ("completeness");--> statement-breakpoint
CREATE INDEX "source_profiles_trust_idx" ON "source_profiles" USING btree ("trust");--> statement-breakpoint
CREATE INDEX "source_profiles_private_sensitive_idx" ON "source_profiles" USING btree ("private_sensitive");--> statement-breakpoint
WITH classified AS (
	SELECT
		"id" AS "document_id",
		"category"::text AS "category",
		"modality"::text AS "modality",
		(
			NULLIF(BTRIM(COALESCE("content", '')), '') IS NOT NULL
			OR NULLIF(BTRIM(COALESCE("html_content", '')), '') IS NOT NULL
		) AS "has_content",
		NULLIF(BTRIM(COALESCE("summary", '')), '') IS NOT NULL AS "has_summary",
		NULLIF(BTRIM(COALESCE("source_url", '')), '') IS NOT NULL AS "has_url",
		LOWER(
			COALESCE("id", '') || ' ' ||
			COALESCE("title", '') || ' ' ||
			COALESCE("source_url", '') || ' ' ||
			COALESCE("site_name", '') || ' ' ||
			COALESCE("tags"::text, '')
		) AS "haystack"
	FROM "documents"
),
policy AS (
	SELECT
		"document_id",
		CASE
			WHEN "haystack" LIKE '%chatgpt%' OR "haystack" LIKE '%chat gpt%' OR "haystack" LIKE '%openai%' THEN 'chatgpt_to_readwise'
			WHEN "document_id" LIKE 'readwise_book_%' THEN 'book_highlights'
			WHEN "category" = 'highlight' THEN 'readwise'
			WHEN "modality" = 'video' OR "category" = 'video' THEN 'video'
			WHEN "modality" = 'audio' OR "haystack" LIKE '%podcast%' THEN 'podcast'
			WHEN "haystack" LIKE '%/uploads/%' THEN 'upload'
			WHEN "has_url" THEN 'reader'
			ELSE 'unknown'
		END AS "origin",
		CASE
			WHEN NOT "has_content" AND NOT "has_summary" AND "has_url" THEN 'metadata_only'
			WHEN NOT "has_content" AND NOT "has_summary" AND NOT "has_url" THEN 'missing_source'
			WHEN "haystack" LIKE '%chatgpt%' OR "haystack" LIKE '%chat gpt%' OR "haystack" LIKE '%openai%' THEN 'partial'
			WHEN "document_id" LIKE 'readwise_book_%' OR "category" = 'highlight' THEN 'partial'
			WHEN "modality" IN ('audio', 'video') OR "haystack" LIKE '%podcast%' THEN 'transcript_only'
			WHEN "has_content" THEN 'complete'
			WHEN "has_summary" THEN 'partial'
			ELSE 'unknown'
		END AS "completeness",
		("category" = 'highlight' OR "document_id" LIKE 'readwise_book_%') AS "high_intent_signal",
		(
			"haystack" LIKE '%private%'
			OR "haystack" LIKE '%sensitive%'
			OR "haystack" LIKE '%confidential%'
			OR "haystack" LIKE '%internal%'
		) AS "private_sensitive",
		"has_content",
		"has_summary",
		"modality"
	FROM classified
),
finalized AS (
	SELECT
		"document_id",
		"origin",
		"completeness",
		CASE
			WHEN "high_intent_signal" THEN 'high_intent'
			WHEN "completeness" = 'complete' THEN 'standard'
			WHEN "completeness" IN ('partial', 'transcript_only') THEN 'limited'
			ELSE 'unknown'
		END AS "trust",
		CASE
			WHEN "completeness" = 'complete' THEN 'full_synthesis'
			WHEN "completeness" IN ('partial', 'transcript_only') THEN 'limited_synthesis'
			WHEN "completeness" = 'metadata_only' THEN 'metadata_only'
			WHEN "completeness" = 'missing_source' THEN 'no_claims'
			ELSE 'unknown'
		END AS "claim_policy",
		"high_intent_signal",
		"private_sensitive",
		(
			'["metadata"]'::jsonb ||
			CASE WHEN "has_content" THEN '["text_content"]'::jsonb ELSE '[]'::jsonb END ||
			CASE WHEN "has_summary" THEN '["summary"]'::jsonb ELSE '[]'::jsonb END ||
			CASE WHEN "modality" IN ('audio', 'video') THEN '["transcript"]'::jsonb ELSE '[]'::jsonb END ||
			CASE WHEN "high_intent_signal" THEN '["curated_highlights"]'::jsonb ELSE '[]'::jsonb END
		) AS "available_material",
		(
			CASE WHEN "completeness" = 'partial' THEN '["full_source_text"]'::jsonb ELSE '[]'::jsonb END ||
			CASE WHEN "completeness" = 'transcript_only' THEN '["non_transcript_source_context"]'::jsonb ELSE '[]'::jsonb END ||
			CASE WHEN "completeness" = 'metadata_only' THEN '["source_content"]'::jsonb ELSE '[]'::jsonb END ||
			CASE WHEN "completeness" = 'missing_source' THEN '["source_content"]'::jsonb ELSE '[]'::jsonb END ||
			CASE WHEN "origin" = 'book_highlights' THEN '["copyrighted_full_book_text"]'::jsonb ELSE '[]'::jsonb END ||
			CASE WHEN "origin" = 'podcast' AND "completeness" <> 'complete' THEN '["full_podcast_context"]'::jsonb ELSE '[]'::jsonb END
		) AS "missing_material",
		"has_content",
		"modality"
	FROM policy
)
INSERT INTO "source_profiles" (
	"document_id",
	"origin",
	"completeness",
	"trust",
	"claim_policy",
	"available_material",
	"missing_material",
	"high_intent_signal",
	"private_sensitive",
	"processing_policy"
)
SELECT
	"document_id",
	"origin"::"source_profile_origin",
	"completeness"::"source_profile_completeness",
	"trust"::"source_profile_trust",
	"claim_policy"::"source_profile_claim_policy",
	"available_material",
	"missing_material",
	"high_intent_signal",
	"private_sensitive",
	jsonb_build_object(
		'canUseForSynthesis', "claim_policy" IN ('full_synthesis', 'limited_synthesis'),
		'canUseForCreator', "claim_policy" IN ('full_synthesis', 'limited_synthesis') AND NOT "private_sensitive",
		'canUseForPublishing', "claim_policy" IN ('full_synthesis', 'limited_synthesis') AND NOT "private_sensitive",
		'autoRunnableGapTypes', to_jsonb(ARRAY_REMOVE(ARRAY[
			CASE WHEN "origin" = 'reader' THEN 'fetch_reader_html' END,
			CASE WHEN "origin" = 'video' THEN 'fetch_public_transcript' END,
			CASE WHEN "origin" = 'upload' THEN 'reprocess_uploaded_file' END,
			CASE WHEN "modality" = 'document' THEN 'parse_owned_document' END,
			CASE WHEN "modality" IN ('audio', 'video') THEN 'transcribe_uploaded_media' END,
			CASE WHEN "has_content" THEN 'rerun_enrichment' END,
			CASE WHEN "has_content" THEN 'rerun_embeddings' END,
			CASE WHEN "has_content" THEN 'rerun_graph_extraction' END,
			CASE WHEN "has_content" THEN 'rerun_topic_synthesis' END
		]::text[], NULL)),
		'manualGapReasons', to_jsonb(ARRAY_REMOVE(ARRAY[
			CASE WHEN "origin" = 'book_highlights' THEN 'copyrighted_full_book_text' END,
			CASE WHEN "private_sensitive" THEN 'private_or_sensitive_source' END,
			CASE WHEN "completeness" = 'partial' THEN 'owner_must_decide_if_partial_source_is_enough' END
		]::text[], NULL))
	)
FROM finalized
ON CONFLICT ("document_id") DO NOTHING;
