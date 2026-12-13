CREATE TYPE "public"."content_angle_type" AS ENUM('teach', 'argue', 'compare', 'story', 'framework', 'checklist', 'trend_response');--> statement-breakpoint
CREATE TYPE "public"."content_audience" AS ENUM('technical_builder', 'technical_leader', 'executive_operator', 'founder_owner', 'general_technical');--> statement-breakpoint
CREATE TYPE "public"."content_idea_format" AS ENUM('linkedin_post', 'x_post', 'x_thread', 'long_form_article_outline', 'conference_talk_outline', 'internal_training_outline', 'presentation_narrative', 'slide_by_slide_outline');--> statement-breakpoint
CREATE TYPE "public"."content_idea_grounding_type" AS ENUM('topic', 'topic_page', 'claim', 'evidence', 'example', 'open_question', 'tension');--> statement-breakpoint
CREATE TYPE "public"."content_idea_status" AS ENUM('generated', 'saved', 'rejected', 'merged', 'archived');--> statement-breakpoint
CREATE TYPE "public"."content_source_strength" AS ENUM('weak', 'moderate', 'strong');--> statement-breakpoint
CREATE TYPE "public"."content_tone" AS ENUM('practical', 'analytical', 'contrarian', 'teaching', 'case_study', 'strategic');--> statement-breakpoint
CREATE TABLE "content_idea_groundings" (
	"content_idea_id" uuid NOT NULL,
	"grounding_type" "content_idea_grounding_type" NOT NULL,
	"grounding_id" varchar(255) NOT NULL,
	"role" varchar(60) DEFAULT 'supports' NOT NULL,
	"strength" real DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_idea_groundings_content_idea_id_grounding_type_grounding_id_pk" PRIMARY KEY("content_idea_id","grounding_type","grounding_id")
);
--> statement-breakpoint
CREATE TABLE "content_ideas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(240) NOT NULL,
	"thesis" text NOT NULL,
	"rationale" text NOT NULL,
	"status" "content_idea_status" DEFAULT 'generated' NOT NULL,
	"target_format" "content_idea_format" NOT NULL,
	"audience" "content_audience" NOT NULL,
	"tone" "content_tone" NOT NULL,
	"angle_type" "content_angle_type" NOT NULL,
	"target_length" varchar(80) DEFAULT 'medium' NOT NULL,
	"source_strength" real NOT NULL,
	"source_strength_bucket" "content_source_strength" NOT NULL,
	"novelty" real NOT NULL,
	"strategic_relevance" real NOT NULL,
	"series_fit" real NOT NULL,
	"usefulness" real NOT NULL,
	"rank_score" real NOT NULL,
	"grounding_summary" text NOT NULL,
	"review_required" boolean DEFAULT false NOT NULL,
	"review_reason" text,
	"model_id" varchar(100) NOT NULL,
	"prompt_version" varchar(80) NOT NULL,
	"generation_source" varchar(80) NOT NULL,
	"generation_batch_id" varchar(120) NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "content_idea_groundings" ADD CONSTRAINT "content_idea_groundings_content_idea_id_content_ideas_id_fk" FOREIGN KEY ("content_idea_id") REFERENCES "public"."content_ideas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_idea_groundings_type_id_idx" ON "content_idea_groundings" USING btree ("grounding_type","grounding_id");--> statement-breakpoint
CREATE INDEX "content_ideas_status_idx" ON "content_ideas" USING btree ("status");--> statement-breakpoint
CREATE INDEX "content_ideas_format_idx" ON "content_ideas" USING btree ("target_format");--> statement-breakpoint
CREATE INDEX "content_ideas_audience_idx" ON "content_ideas" USING btree ("audience");--> statement-breakpoint
CREATE INDEX "content_ideas_source_strength_idx" ON "content_ideas" USING btree ("source_strength_bucket");--> statement-breakpoint
CREATE INDEX "content_ideas_rank_idx" ON "content_ideas" USING btree ("rank_score");--> statement-breakpoint
CREATE INDEX "content_ideas_generation_batch_idx" ON "content_ideas" USING btree ("generation_batch_id");