CREATE TYPE "public"."document_category" AS ENUM('article', 'email', 'rss', 'highlight', 'note', 'pdf', 'epub', 'tweet', 'video');--> statement-breakpoint
CREATE TYPE "public"."document_location" AS ENUM('new', 'later', 'shortlist', 'archive', 'feed');--> statement-breakpoint
CREATE TYPE "public"."document_status" AS ENUM('queued', 'proposing', 'awaiting_approval', 'committed', 'skipped', 'error');--> statement-breakpoint
CREATE TYPE "public"."event_type" AS ENUM('document_ingested', 'proposals_generated', 'proposals_approved', 'highlights_published', 'index_upserted', 'graph_canonicalization_needed', 'graph_canonicalization_resolved', 'question_asked', 'answer_generated');--> statement-breakpoint
CREATE TYPE "public"."proposal_status" AS ENUM('pending', 'approved', 'rejected', 'edited');--> statement-breakpoint
CREATE TYPE "public"."run_status" AS ENUM('pending', 'running', 'completed', 'failed', 'cancelled');--> statement-breakpoint
CREATE TABLE "ai_usage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"provider" varchar(50) NOT NULL,
	"model_id" varchar(100) NOT NULL,
	"input_tokens" integer NOT NULL,
	"output_tokens" integer NOT NULL,
	"total_tokens" integer NOT NULL,
	"input_cost_usd" real,
	"output_cost_usd" real,
	"total_cost_usd" real,
	"operation" varchar(100) NOT NULL,
	"document_id" varchar(255),
	"run_id" uuid,
	"latency_ms" integer,
	"cached" boolean DEFAULT false,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "approvals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"proposal_id" uuid NOT NULL,
	"document_id" varchar(255) NOT NULL,
	"candidate_index" integer NOT NULL,
	"status" "proposal_status" DEFAULT 'pending' NOT NULL,
	"original_text" text NOT NULL,
	"edited_text" text,
	"char_start" integer,
	"char_end" integer,
	"text_hash" varchar(64),
	"annotator_notes" text,
	"readwise_highlight_id" varchar(255),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone,
	"published_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "documents" (
	"id" varchar(255) PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"author" text,
	"source_url" text,
	"site_name" text,
	"word_count" integer,
	"reading_progress" real DEFAULT 0,
	"category" "document_category" NOT NULL,
	"location" "document_location" NOT NULL,
	"tags" jsonb DEFAULT '[]'::jsonb,
	"content" text,
	"summary" text,
	"image_url" text,
	"status" "document_status" DEFAULT 'queued' NOT NULL,
	"last_error" text,
	"published_at" timestamp with time zone,
	"first_opened_at" timestamp with time zone,
	"last_opened_at" timestamp with time zone,
	"saved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"processed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" "event_type" NOT NULL,
	"version" varchar(20) DEFAULT '1.0' NOT NULL,
	"document_id" varchar(255),
	"run_id" uuid,
	"payload" jsonb NOT NULL,
	"source" varchar(100),
	"correlation_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" varchar(255) NOT NULL,
	"model_id" varchar(100) NOT NULL,
	"prompt_version" varchar(50) NOT NULL,
	"candidates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"generated_summary" text,
	"suggested_tags" jsonb DEFAULT '[]'::jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"workflow_name" varchar(100) NOT NULL,
	"workflow_version" varchar(50),
	"triggered_by" varchar(100),
	"document_id" varchar(255),
	"status" "run_status" DEFAULT 'pending' NOT NULL,
	"error_message" text,
	"error_stack" text,
	"duration_ms" integer,
	"steps_completed" integer DEFAULT 0,
	"total_steps" integer,
	"input" jsonb,
	"output" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "telegram_sessions" (
	"chat_id" varchar(50) PRIMARY KEY NOT NULL,
	"data" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"current_document_id" varchar(255),
	"current_proposal_id" uuid,
	"pagination_offset" integer DEFAULT 0,
	"pagination_total" integer,
	"preferences" jsonb DEFAULT '{}'::jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_proposal_id_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."proposals"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "events" ADD CONSTRAINT "events_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "proposals" ADD CONSTRAINT "proposals_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "runs" ADD CONSTRAINT "runs_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "ai_usage_provider_idx" ON "ai_usage" USING btree ("provider");--> statement-breakpoint
CREATE INDEX "ai_usage_model_id_idx" ON "ai_usage" USING btree ("model_id");--> statement-breakpoint
CREATE INDEX "ai_usage_operation_idx" ON "ai_usage" USING btree ("operation");--> statement-breakpoint
CREATE INDEX "ai_usage_created_at_idx" ON "ai_usage" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "approvals_proposal_id_idx" ON "approvals" USING btree ("proposal_id");--> statement-breakpoint
CREATE INDEX "approvals_document_id_idx" ON "approvals" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "approvals_status_idx" ON "approvals" USING btree ("status");--> statement-breakpoint
CREATE INDEX "documents_status_idx" ON "documents" USING btree ("status");--> statement-breakpoint
CREATE INDEX "documents_category_idx" ON "documents" USING btree ("category");--> statement-breakpoint
CREATE INDEX "documents_location_idx" ON "documents" USING btree ("location");--> statement-breakpoint
CREATE INDEX "documents_created_at_idx" ON "documents" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "events_type_idx" ON "events" USING btree ("type");--> statement-breakpoint
CREATE INDEX "events_document_id_idx" ON "events" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "events_run_id_idx" ON "events" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "events_created_at_idx" ON "events" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "events_correlation_id_idx" ON "events" USING btree ("correlation_id");--> statement-breakpoint
CREATE INDEX "proposals_document_id_idx" ON "proposals" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "proposals_created_at_idx" ON "proposals" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "runs_workflow_name_idx" ON "runs" USING btree ("workflow_name");--> statement-breakpoint
CREATE INDEX "runs_status_idx" ON "runs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "runs_document_id_idx" ON "runs" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "runs_created_at_idx" ON "runs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "telegram_sessions_updated_at_idx" ON "telegram_sessions" USING btree ("updated_at");