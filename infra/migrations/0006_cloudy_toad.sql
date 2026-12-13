CREATE TYPE "public"."gap_queue_run_status" AS ENUM('not_run', 'running', 'succeeded', 'retryable_failed', 'terminal_failed', 'refused');--> statement-breakpoint
ALTER TYPE "public"."gap_queue_event_type" ADD VALUE 'automation_started';--> statement-breakpoint
ALTER TYPE "public"."gap_queue_event_type" ADD VALUE 'automation_succeeded';--> statement-breakpoint
ALTER TYPE "public"."gap_queue_event_type" ADD VALUE 'automation_failed';--> statement-breakpoint
ALTER TYPE "public"."gap_queue_event_type" ADD VALUE 'automation_refused';--> statement-breakpoint
CREATE TABLE "gap_queue_automation_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_origin" "source_profile_origin" NOT NULL,
	"auto_run_enabled" boolean DEFAULT true NOT NULL,
	"allowed_gap_types" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"manual_only_gap_types" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"max_attempts" integer DEFAULT 3 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gap_queue_items" ADD COLUMN "last_run_status" "gap_queue_run_status" DEFAULT 'not_run' NOT NULL;--> statement-breakpoint
ALTER TABLE "gap_queue_items" ADD COLUMN "last_run_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "gap_queue_items" ADD COLUMN "last_run_reason" text;--> statement-breakpoint
ALTER TABLE "gap_queue_items" ADD COLUMN "run_attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "gap_queue_automation_settings_origin_idx" ON "gap_queue_automation_settings" USING btree ("source_origin");--> statement-breakpoint
CREATE INDEX "gap_queue_automation_settings_enabled_idx" ON "gap_queue_automation_settings" USING btree ("auto_run_enabled");--> statement-breakpoint
CREATE INDEX "gap_queue_items_last_run_status_idx" ON "gap_queue_items" USING btree ("last_run_status");