-- Migration: Add embeddings cache and indexing jobs tables for Phase 3.1
-- Date: 2024-12-09

-- Create embeddings_cache table for caching embedding vectors
CREATE TABLE "embeddings_cache" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content_hash" varchar(64) NOT NULL UNIQUE,
	"document_id" varchar(255),
	"chunk_id" varchar(255),
	"chunk_index" integer,
	"model" varchar(100) NOT NULL,
	"dimensions" integer NOT NULL,
	"vector_id" varchar(255) NOT NULL,
	"text_preview" text,
	"token_count" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint

-- Create indexing_jobs table for tracking document indexing operations
CREATE TABLE "indexing_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" varchar(255) NOT NULL,
	"scope" varchar(20) NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"priority" integer DEFAULT 0,
	"correlation_id" varchar(255),
	"processed_chunks" integer DEFAULT 0,
	"cached_chunks" integer DEFAULT 0,
	"total_chunks" integer,
	"retry_count" integer DEFAULT 0,
	"max_retries" integer DEFAULT 3,
	"error_message" text,
	"error_stack" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint

-- Add foreign key constraint for document_id (optional - allows orphaned cache entries)
ALTER TABLE "embeddings_cache" ADD CONSTRAINT "embeddings_cache_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint

-- Add indexes for embeddings_cache
CREATE INDEX "embeddings_cache_content_hash_idx" ON "embeddings_cache" USING btree ("content_hash");
--> statement-breakpoint
CREATE INDEX "embeddings_cache_document_id_idx" ON "embeddings_cache" USING btree ("document_id");
--> statement-breakpoint
CREATE INDEX "embeddings_cache_model_idx" ON "embeddings_cache" USING btree ("model");
--> statement-breakpoint
CREATE INDEX "embeddings_cache_last_used_at_idx" ON "embeddings_cache" USING btree ("last_used_at");
--> statement-breakpoint
CREATE INDEX "embeddings_cache_created_at_idx" ON "embeddings_cache" USING btree ("created_at");
--> statement-breakpoint

-- Add indexes for indexing_jobs
CREATE INDEX "indexing_jobs_document_id_idx" ON "indexing_jobs" USING btree ("document_id");
--> statement-breakpoint
CREATE INDEX "indexing_jobs_status_idx" ON "indexing_jobs" USING btree ("status");
--> statement-breakpoint
CREATE INDEX "indexing_jobs_scope_idx" ON "indexing_jobs" USING btree ("scope");
--> statement-breakpoint
CREATE INDEX "indexing_jobs_correlation_id_idx" ON "indexing_jobs" USING btree ("correlation_id");
--> statement-breakpoint
CREATE INDEX "indexing_jobs_created_at_idx" ON "indexing_jobs" USING btree ("created_at");
--> statement-breakpoint
CREATE INDEX "indexing_jobs_priority_status_idx" ON "indexing_jobs" USING btree ("priority" DESC, "status");
