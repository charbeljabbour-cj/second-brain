CREATE TYPE "public"."decision_status" AS ENUM('succeeded', 'failed', 'deferred');--> statement-breakpoint
CREATE TYPE "public"."decision_type" AS ENUM('source_profile_classification', 'gap_queue_routing', 'concept_canonicalization', 'topic_anchor_resolution', 'topic_variant_resolution', 'topic_page_refresh_materiality', 'creator_grounding_risk');--> statement-breakpoint
CREATE TABLE "decision_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"decision_type" "decision_type" NOT NULL,
	"status" "decision_status" NOT NULL,
	"prompt_version" varchar(80) NOT NULL,
	"model_id" varchar(100) NOT NULL,
	"schema_version" varchar(40) NOT NULL,
	"input_summary" jsonb NOT NULL,
	"output" jsonb,
	"confidence" real,
	"rationale" text,
	"error_message" text,
	"document_id" varchar(255),
	"run_id" uuid,
	"correlation_id" uuid,
	"input_tokens" integer,
	"output_tokens" integer,
	"total_tokens" integer,
	"latency_ms" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "decision_records" ADD CONSTRAINT "decision_records_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "decision_records" ADD CONSTRAINT "decision_records_run_id_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "decision_records_type_idx" ON "decision_records" USING btree ("decision_type");--> statement-breakpoint
CREATE INDEX "decision_records_status_idx" ON "decision_records" USING btree ("status");--> statement-breakpoint
CREATE INDEX "decision_records_document_id_idx" ON "decision_records" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "decision_records_run_id_idx" ON "decision_records" USING btree ("run_id");--> statement-breakpoint
CREATE INDEX "decision_records_correlation_id_idx" ON "decision_records" USING btree ("correlation_id");--> statement-breakpoint
CREATE INDEX "decision_records_created_at_idx" ON "decision_records" USING btree ("created_at");