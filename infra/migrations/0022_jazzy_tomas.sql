CREATE TYPE "public"."publish_snapshot_status" AS ENUM('approved', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."publishing_audit_event_type" AS ENUM('snapshot_created', 'approval_granted', 'approval_cancelled');--> statement-breakpoint
ALTER TYPE "public"."content_calendar_approval_state" ADD VALUE 'publishing_approved' BEFORE 'blocked';--> statement-breakpoint
CREATE TABLE "publish_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content_draft_id" uuid NOT NULL,
	"content_draft_version_id" uuid NOT NULL,
	"content_idea_id" uuid NOT NULL,
	"source_draft_version" integer NOT NULL,
	"final_title" varchar(240) NOT NULL,
	"final_text" text NOT NULL,
	"media_refs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"target_platform" "content_draft_platform" NOT NULL,
	"status" "publish_snapshot_status" DEFAULT 'approved' NOT NULL,
	"approved_by" varchar(120) NOT NULL,
	"approved_at" timestamp with time zone DEFAULT now() NOT NULL,
	"cancelled_by" varchar(120),
	"cancelled_at" timestamp with time zone,
	"cancellation_reason" text,
	"approval_note" text,
	"source_draft_updated_at" timestamp with time zone NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "publishing_audit_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"publish_snapshot_id" uuid NOT NULL,
	"content_draft_id" uuid NOT NULL,
	"content_draft_version_id" uuid NOT NULL,
	"event_type" "publishing_audit_event_type" NOT NULL,
	"actor_id" varchar(120),
	"previous_status" "publish_snapshot_status",
	"new_status" "publish_snapshot_status",
	"note" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "publish_snapshots" ADD CONSTRAINT "publish_snapshots_content_draft_id_content_drafts_id_fk" FOREIGN KEY ("content_draft_id") REFERENCES "public"."content_drafts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publish_snapshots" ADD CONSTRAINT "publish_snapshots_content_draft_version_id_content_draft_versions_id_fk" FOREIGN KEY ("content_draft_version_id") REFERENCES "public"."content_draft_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publish_snapshots" ADD CONSTRAINT "publish_snapshots_content_idea_id_content_ideas_id_fk" FOREIGN KEY ("content_idea_id") REFERENCES "public"."content_ideas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publishing_audit_events" ADD CONSTRAINT "publishing_audit_events_publish_snapshot_id_publish_snapshots_id_fk" FOREIGN KEY ("publish_snapshot_id") REFERENCES "public"."publish_snapshots"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publishing_audit_events" ADD CONSTRAINT "publishing_audit_events_content_draft_id_content_drafts_id_fk" FOREIGN KEY ("content_draft_id") REFERENCES "public"."content_drafts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "publishing_audit_events" ADD CONSTRAINT "publishing_audit_events_content_draft_version_id_content_draft_versions_id_fk" FOREIGN KEY ("content_draft_version_id") REFERENCES "public"."content_draft_versions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "publish_snapshots_active_draft_platform_idx" ON "publish_snapshots" USING btree ("content_draft_id","target_platform") WHERE "publish_snapshots"."status" = 'approved';--> statement-breakpoint
CREATE INDEX "publish_snapshots_draft_idx" ON "publish_snapshots" USING btree ("content_draft_id");--> statement-breakpoint
CREATE INDEX "publish_snapshots_version_idx" ON "publish_snapshots" USING btree ("content_draft_version_id");--> statement-breakpoint
CREATE INDEX "publish_snapshots_platform_idx" ON "publish_snapshots" USING btree ("target_platform");--> statement-breakpoint
CREATE INDEX "publish_snapshots_status_idx" ON "publish_snapshots" USING btree ("status");--> statement-breakpoint
CREATE INDEX "publish_snapshots_approved_at_idx" ON "publish_snapshots" USING btree ("approved_at");--> statement-breakpoint
CREATE INDEX "publishing_audit_events_snapshot_idx" ON "publishing_audit_events" USING btree ("publish_snapshot_id");--> statement-breakpoint
CREATE INDEX "publishing_audit_events_draft_idx" ON "publishing_audit_events" USING btree ("content_draft_id");--> statement-breakpoint
CREATE INDEX "publishing_audit_events_type_idx" ON "publishing_audit_events" USING btree ("event_type");--> statement-breakpoint
CREATE INDEX "publishing_audit_events_created_at_idx" ON "publishing_audit_events" USING btree ("created_at");