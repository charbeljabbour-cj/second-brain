CREATE TYPE "public"."document_processing_status" AS ENUM('queued', 'processing', 'completed', 'failed');--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "processing_status" "document_processing_status" DEFAULT 'queued' NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "processing_error" text;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "processing_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "processing_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "processing_completed_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "documents" ADD COLUMN "processing_updated_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
UPDATE "documents" AS d
SET
	"processing_status" = 'completed',
	"processing_completed_at" = COALESCE(d."processed_at", d."updated_at"),
	"processing_updated_at" = COALESCE(d."processed_at", d."updated_at")
WHERE
	d."processed_at" IS NOT NULL
	OR EXISTS (
		SELECT 1 FROM "indexing_jobs" AS j
		WHERE j."document_id" = d."id" AND j."status" = 'completed'
	)
	OR EXISTS (
		SELECT 1 FROM "evidence_records" AS e
		WHERE e."document_id" = d."id"
	);--> statement-breakpoint
UPDATE "documents"
SET "status" = 'skipped', "last_error" = NULL, "updated_at" = now()
WHERE
	"modality_metadata" ->> 'sourceCoverage' = 'highlights_only'
	AND "status" IN ('queued', 'proposing', 'error');--> statement-breakpoint
CREATE INDEX "documents_processing_status_idx" ON "documents" USING btree ("processing_status");--> statement-breakpoint
CREATE INDEX "documents_processing_updated_at_idx" ON "documents" USING btree ("processing_updated_at");
