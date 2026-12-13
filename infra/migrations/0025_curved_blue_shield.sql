ALTER TYPE "public"."performance_feedback_target_type" ADD VALUE 'publish_snapshot' BEFORE 'content_idea';--> statement-breakpoint
ALTER TYPE "public"."publishing_job_event_type" ADD VALUE 'metrics_import_started';--> statement-breakpoint
ALTER TYPE "public"."publishing_job_event_type" ADD VALUE 'metrics_imported';--> statement-breakpoint
ALTER TYPE "public"."publishing_job_event_type" ADD VALUE 'metrics_import_failed';--> statement-breakpoint
ALTER TYPE "public"."publishing_job_event_type" ADD VALUE 'metrics_retry_scheduled';--> statement-breakpoint
ALTER TYPE "public"."publishing_job_event_type" ADD VALUE 'metrics_terminal_failed';--> statement-breakpoint
ALTER TABLE "content_performance_feedback" ADD COLUMN "publish_snapshot_id" uuid;--> statement-breakpoint
ALTER TABLE "content_performance_feedback" ADD CONSTRAINT "content_performance_feedback_publish_snapshot_id_publish_snapshots_id_fk" FOREIGN KEY ("publish_snapshot_id") REFERENCES "public"."publish_snapshots"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_performance_feedback_snapshot_idx" ON "content_performance_feedback" USING btree ("publish_snapshot_id");