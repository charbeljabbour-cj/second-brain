CREATE TYPE "public"."content_idea_event_type" AS ENUM('saved', 'rejected', 'merged', 'regenerated', 'annotated');--> statement-breakpoint
CREATE TYPE "public"."content_memory_source_type" AS ENUM('content_idea', 'content_draft', 'published_artifact');--> statement-breakpoint
CREATE TABLE "content_idea_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content_idea_id" uuid NOT NULL,
	"event_type" "content_idea_event_type" NOT NULL,
	"previous_status" "content_idea_status",
	"new_status" "content_idea_status",
	"target_idea_id" uuid,
	"actor_id" varchar(120),
	"note" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "content_memory_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_type" "content_memory_source_type" NOT NULL,
	"source_id" varchar(255) NOT NULL,
	"title" varchar(240) NOT NULL,
	"summary" text NOT NULL,
	"target_format" "content_idea_format",
	"audience" "content_audience",
	"angle_type" "content_angle_type",
	"topic_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"claim_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"evidence_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" varchar(40) DEFAULT 'active' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_used_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "content_ideas" ADD COLUMN "annotation" text;--> statement-breakpoint
ALTER TABLE "content_ideas" ADD COLUMN "merged_into_idea_id" uuid;--> statement-breakpoint
ALTER TABLE "content_ideas" ADD COLUMN "last_action_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "content_ideas" ADD COLUMN "saved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "content_ideas" ADD COLUMN "rejected_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "content_idea_events" ADD CONSTRAINT "content_idea_events_content_idea_id_content_ideas_id_fk" FOREIGN KEY ("content_idea_id") REFERENCES "public"."content_ideas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_idea_events_idea_idx" ON "content_idea_events" USING btree ("content_idea_id");--> statement-breakpoint
CREATE INDEX "content_idea_events_type_idx" ON "content_idea_events" USING btree ("event_type");--> statement-breakpoint
CREATE INDEX "content_idea_events_target_idx" ON "content_idea_events" USING btree ("target_idea_id");--> statement-breakpoint
CREATE UNIQUE INDEX "content_memory_source_unique_idx" ON "content_memory_items" USING btree ("source_type","source_id");--> statement-breakpoint
CREATE INDEX "content_memory_format_idx" ON "content_memory_items" USING btree ("target_format");--> statement-breakpoint
CREATE INDEX "content_memory_audience_idx" ON "content_memory_items" USING btree ("audience");--> statement-breakpoint
CREATE INDEX "content_memory_angle_idx" ON "content_memory_items" USING btree ("angle_type");--> statement-breakpoint
CREATE INDEX "content_ideas_merged_into_idx" ON "content_ideas" USING btree ("merged_into_idea_id");