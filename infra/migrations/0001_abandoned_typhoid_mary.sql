CREATE TYPE "public"."modality" AS ENUM('text', 'audio', 'image', 'video', 'document');--> statement-breakpoint
CREATE TYPE "public"."rejection_category" AS ENUM('too_generic', 'too_specific', 'wrong_section', 'out_of_context', 'incomplete', 'not_interesting', 'already_known', 'not_actionable', 'off_topic', 'factually_wrong', 'misleading', 'duplicate', 'poor_phrasing', 'formatting_issue', 'truncated', 'encoding_issue', 'summary_too_long', 'summary_too_short', 'summary_inaccurate', 'other');--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "embeddings_cache" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content_hash" varchar(64) NOT NULL,
	"document_id" varchar(255),
	"chunk_id" varchar(255),
	"chunk_index" integer,
	"model" varchar(100) NOT NULL,
	"dimensions" integer NOT NULL,
	"vector_id" varchar(255) NOT NULL,
	"text_preview" text,
	"token_count" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "embeddings_cache_content_hash_unique" UNIQUE("content_hash")
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "indexing_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" varchar(255) NOT NULL,
	"scope" varchar(20) NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"total_chunks" integer,
	"processed_chunks" integer DEFAULT 0,
	"cached_chunks" integer DEFAULT 0,
	"error_message" text,
	"error_stack" text,
	"retry_count" integer DEFAULT 0,
	"max_retries" integer DEFAULT 3,
	"correlation_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "rejections" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"approval_id" uuid NOT NULL,
	"proposal_id" uuid NOT NULL,
	"document_id" varchar(255) NOT NULL,
	"candidate_index" integer NOT NULL,
	"rejected_text" text NOT NULL,
	"is_summary" boolean DEFAULT false NOT NULL,
	"category" "rejection_category" NOT NULL,
	"freeform_reason" text,
	"document_category" "document_category",
	"document_title" text,
	"model_used" varchar(100),
	"prompt_version" varchar(50),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "modality" "modality" DEFAULT 'text' NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN IF NOT EXISTS "modality_metadata" jsonb;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'embeddings_cache_document_id_documents_id_fk'
  ) THEN
    ALTER TABLE "embeddings_cache" ADD CONSTRAINT "embeddings_cache_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'indexing_jobs_document_id_documents_id_fk'
  ) THEN
    ALTER TABLE "indexing_jobs" ADD CONSTRAINT "indexing_jobs_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;
  END IF;
END $$;--> statement-breakpoint
ALTER TABLE "rejections" ADD CONSTRAINT "rejections_approval_id_approvals_id_fk" FOREIGN KEY ("approval_id") REFERENCES "public"."approvals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rejections" ADD CONSTRAINT "rejections_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rejections" ADD CONSTRAINT "rejections_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "embeddings_cache_content_hash_idx" ON "embeddings_cache" USING btree ("content_hash");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "embeddings_cache_document_id_idx" ON "embeddings_cache" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "embeddings_cache_model_idx" ON "embeddings_cache" USING btree ("model");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "embeddings_cache_last_used_at_idx" ON "embeddings_cache" USING btree ("last_used_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "indexing_jobs_document_id_idx" ON "indexing_jobs" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "indexing_jobs_status_idx" ON "indexing_jobs" USING btree ("status");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "indexing_jobs_created_at_idx" ON "indexing_jobs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "indexing_jobs_correlation_id_idx" ON "indexing_jobs" USING btree ("correlation_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rejections_approval_id_idx" ON "rejections" USING btree ("approval_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rejections_document_id_idx" ON "rejections" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rejections_category_idx" ON "rejections" USING btree ("category");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rejections_created_at_idx" ON "rejections" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "rejections_model_used_idx" ON "rejections" USING btree ("model_used");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "documents_modality_idx" ON "documents" USING btree ("modality");
