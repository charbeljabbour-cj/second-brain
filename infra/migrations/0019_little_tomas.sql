CREATE TYPE "public"."performance_feedback_source" AS ENUM('manual', 'csv_import', 'platform_import');--> statement-breakpoint
CREATE TYPE "public"."performance_feedback_target_type" AS ENUM('content_idea', 'content_draft', 'angle', 'topic', 'claim', 'content_series');--> statement-breakpoint
CREATE TABLE "content_performance_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" "performance_feedback_source" DEFAULT 'manual' NOT NULL,
	"target_type" "performance_feedback_target_type" NOT NULL,
	"target_id" varchar(255) NOT NULL,
	"content_idea_id" uuid,
	"content_draft_id" uuid,
	"content_series_id" uuid,
	"topic_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"claim_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"evidence_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"angle_type" "content_angle_type",
	"platform" "content_draft_platform",
	"format" "content_idea_format",
	"impressions" integer,
	"engagements" integer,
	"saves" integer,
	"comments" integer,
	"replies" integer,
	"clicks" integer,
	"platform_url" text,
	"qualitative_note" text,
	"outcome_score" real DEFAULT 0.5 NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"imported_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "content_performance_feedback" ADD CONSTRAINT "content_performance_feedback_content_idea_id_content_ideas_id_fk" FOREIGN KEY ("content_idea_id") REFERENCES "public"."content_ideas"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_performance_feedback" ADD CONSTRAINT "content_performance_feedback_content_draft_id_content_drafts_id_fk" FOREIGN KEY ("content_draft_id") REFERENCES "public"."content_drafts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_performance_feedback" ADD CONSTRAINT "content_performance_feedback_content_series_id_content_series_id_fk" FOREIGN KEY ("content_series_id") REFERENCES "public"."content_series"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_performance_feedback_target_idx" ON "content_performance_feedback" USING btree ("target_type","target_id");--> statement-breakpoint
CREATE INDEX "content_performance_feedback_idea_idx" ON "content_performance_feedback" USING btree ("content_idea_id");--> statement-breakpoint
CREATE INDEX "content_performance_feedback_draft_idx" ON "content_performance_feedback" USING btree ("content_draft_id");--> statement-breakpoint
CREATE INDEX "content_performance_feedback_series_idx" ON "content_performance_feedback" USING btree ("content_series_id");--> statement-breakpoint
CREATE INDEX "content_performance_feedback_angle_idx" ON "content_performance_feedback" USING btree ("angle_type");--> statement-breakpoint
CREATE INDEX "content_performance_feedback_platform_idx" ON "content_performance_feedback" USING btree ("platform");--> statement-breakpoint
CREATE INDEX "content_performance_feedback_format_idx" ON "content_performance_feedback" USING btree ("format");--> statement-breakpoint
CREATE INDEX "content_performance_feedback_score_idx" ON "content_performance_feedback" USING btree ("outcome_score");--> statement-breakpoint
CREATE INDEX "content_performance_feedback_occurred_idx" ON "content_performance_feedback" USING btree ("occurred_at");