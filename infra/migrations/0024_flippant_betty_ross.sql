CREATE TYPE "public"."publishing_job_event_type" AS ENUM('scheduled', 'rescheduled', 'cancelled', 'claimed', 'attempt_started', 'attempt_failed', 'retry_scheduled', 'posted', 'duplicate_skipped', 'terminal_failed');--> statement-breakpoint
CREATE TYPE "public"."publishing_job_status" AS ENUM('scheduled', 'posting', 'retrying', 'posted', 'failed', 'cancelled');--> statement-breakpoint
CREATE TABLE "publishing_job_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"publishing_job_id" uuid NOT NULL,
	"publish_snapshot_id" uuid NOT NULL,
	"event_type" "publishing_job_event_type" NOT NULL,
	"actor_id" varchar(120),
	"previous_status" "publishing_job_status",
	"new_status" "publishing_job_status",
	"note" text,
	"error_kind" varchar(80),
	"error_message" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "publishing_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"publish_snapshot_id" uuid NOT NULL,
	"content_draft_id" uuid NOT NULL,
	"target_platform" "content_draft_platform" NOT NULL,
	"status" "publishing_job_status" DEFAULT 'scheduled' NOT NULL,
	"scheduled_for" timestamp with time zone NOT NULL,
	"next_attempt_at" timestamp with time zone NOT NULL,
	"claimed_at" timestamp with time zone,
	"posted_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancelled_by" varchar(120),
	"cancellation_reason" text,
	"attempt_count" integer DEFAULT 0 NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"idempotency_key" varchar(240) NOT NULL,
	"platform_post_id" varchar(240),
	"platform_url" text,
	"last_error_kind" varchar(80),
	"last_error_message" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "publishing_job_events" ADD CONSTRAINT "publishing_job_events_publishing_job_id_publishing_jobs_id_fk" FOREIGN KEY ("publishing_job_id") REFERENCES "public"."publishing_jobs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publishing_job_events" ADD CONSTRAINT "publishing_job_events_publish_snapshot_id_publish_snapshots_id_fk" FOREIGN KEY ("publish_snapshot_id") REFERENCES "public"."publish_snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publishing_jobs" ADD CONSTRAINT "publishing_jobs_publish_snapshot_id_publish_snapshots_id_fk" FOREIGN KEY ("publish_snapshot_id") REFERENCES "public"."publish_snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publishing_jobs" ADD CONSTRAINT "publishing_jobs_content_draft_id_content_drafts_id_fk" FOREIGN KEY ("content_draft_id") REFERENCES "public"."content_drafts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "publishing_job_events_job_idx" ON "publishing_job_events" USING btree ("publishing_job_id");--> statement-breakpoint
CREATE INDEX "publishing_job_events_snapshot_idx" ON "publishing_job_events" USING btree ("publish_snapshot_id");--> statement-breakpoint
CREATE INDEX "publishing_job_events_type_idx" ON "publishing_job_events" USING btree ("event_type");--> statement-breakpoint
CREATE INDEX "publishing_job_events_created_at_idx" ON "publishing_job_events" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "publishing_jobs_snapshot_non_cancelled_idx" ON "publishing_jobs" USING btree ("publish_snapshot_id") WHERE "publishing_jobs"."status" <> 'cancelled';--> statement-breakpoint
CREATE UNIQUE INDEX "publishing_jobs_idempotency_idx" ON "publishing_jobs" USING btree ("idempotency_key");--> statement-breakpoint
CREATE INDEX "publishing_jobs_snapshot_idx" ON "publishing_jobs" USING btree ("publish_snapshot_id");--> statement-breakpoint
CREATE INDEX "publishing_jobs_draft_idx" ON "publishing_jobs" USING btree ("content_draft_id");--> statement-breakpoint
CREATE INDEX "publishing_jobs_status_next_attempt_idx" ON "publishing_jobs" USING btree ("status","next_attempt_at");--> statement-breakpoint
CREATE INDEX "publishing_jobs_platform_idx" ON "publishing_jobs" USING btree ("target_platform");