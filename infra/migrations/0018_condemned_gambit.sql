CREATE TYPE "public"."content_calendar_approval_state" AS ENUM('not_reviewed', 'needs_review', 'internally_approved', 'publishing_approval_required', 'blocked');--> statement-breakpoint
CREATE TYPE "public"."content_calendar_status" AS ENUM('idea', 'selected', 'drafting', 'ready_for_review', 'approved', 'scheduled', 'published', 'archived');--> statement-breakpoint
CREATE TABLE "content_calendar_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"item_type" "content_series_item_type" NOT NULL,
	"item_id" uuid NOT NULL,
	"status" "content_calendar_status" DEFAULT 'selected' NOT NULL,
	"target_platform" "content_draft_platform" NOT NULL,
	"planned_date" timestamp with time zone NOT NULL,
	"content_series_id" uuid,
	"angle_type" "content_angle_type" NOT NULL,
	"approval_state" "content_calendar_approval_state" DEFAULT 'not_reviewed' NOT NULL,
	"note" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "content_calendar_items" ADD CONSTRAINT "content_calendar_items_content_series_id_content_series_id_fk" FOREIGN KEY ("content_series_id") REFERENCES "public"."content_series"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "content_calendar_items_source_unique_idx" ON "content_calendar_items" USING btree ("item_type","item_id");--> statement-breakpoint
CREATE INDEX "content_calendar_items_planned_date_idx" ON "content_calendar_items" USING btree ("planned_date");--> statement-breakpoint
CREATE INDEX "content_calendar_items_platform_idx" ON "content_calendar_items" USING btree ("target_platform");--> statement-breakpoint
CREATE INDEX "content_calendar_items_status_idx" ON "content_calendar_items" USING btree ("status");--> statement-breakpoint
CREATE INDEX "content_calendar_items_approval_idx" ON "content_calendar_items" USING btree ("approval_state");--> statement-breakpoint
CREATE INDEX "content_calendar_items_series_idx" ON "content_calendar_items" USING btree ("content_series_id");--> statement-breakpoint
CREATE INDEX "content_calendar_items_item_idx" ON "content_calendar_items" USING btree ("item_type","item_id");