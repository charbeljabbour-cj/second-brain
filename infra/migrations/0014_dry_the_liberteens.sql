CREATE TYPE "public"."content_draft_grounding_type" AS ENUM('content_idea', 'claim', 'evidence', 'example');--> statement-breakpoint
CREATE TYPE "public"."content_draft_platform" AS ENUM('linkedin', 'x');--> statement-breakpoint
CREATE TYPE "public"."content_draft_status" AS ENUM('draft', 'needs_review', 'ready_for_review', 'approved', 'archived');--> statement-breakpoint
CREATE TABLE "content_draft_groundings" (
	"content_draft_id" uuid NOT NULL,
	"grounding_type" "content_draft_grounding_type" NOT NULL,
	"grounding_id" varchar(255) NOT NULL,
	"role" varchar(60) DEFAULT 'supports' NOT NULL,
	"strength" real DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "content_draft_groundings_content_draft_id_grounding_type_grounding_id_pk" PRIMARY KEY("content_draft_id","grounding_type","grounding_id")
);
--> statement-breakpoint
CREATE TABLE "content_drafts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content_idea_id" uuid NOT NULL,
	"title" varchar(240) NOT NULL,
	"body" text NOT NULL,
	"status" "content_draft_status" DEFAULT 'draft' NOT NULL,
	"target_format" "content_idea_format" NOT NULL,
	"target_platform" "content_draft_platform" NOT NULL,
	"audience" "content_audience" NOT NULL,
	"tone" "content_tone" NOT NULL,
	"angle_type" "content_angle_type" NOT NULL,
	"angle_summary" text NOT NULL,
	"target_length" varchar(80) DEFAULT 'medium' NOT NULL,
	"source_backed_claims" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"speculative_commentary" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"grounding_summary" text NOT NULL,
	"review_required" boolean DEFAULT false NOT NULL,
	"review_reason" text,
	"warnings" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"model_id" varchar(100) NOT NULL,
	"prompt_version" varchar(80) NOT NULL,
	"generation_batch_id" varchar(120) NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "content_draft_groundings" ADD CONSTRAINT "content_draft_groundings_content_draft_id_content_drafts_id_fk" FOREIGN KEY ("content_draft_id") REFERENCES "public"."content_drafts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "content_drafts" ADD CONSTRAINT "content_drafts_content_idea_id_content_ideas_id_fk" FOREIGN KEY ("content_idea_id") REFERENCES "public"."content_ideas"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_draft_groundings_type_id_idx" ON "content_draft_groundings" USING btree ("grounding_type","grounding_id");--> statement-breakpoint
CREATE INDEX "content_drafts_idea_idx" ON "content_drafts" USING btree ("content_idea_id");--> statement-breakpoint
CREATE INDEX "content_drafts_status_idx" ON "content_drafts" USING btree ("status");--> statement-breakpoint
CREATE INDEX "content_drafts_format_idx" ON "content_drafts" USING btree ("target_format");--> statement-breakpoint
CREATE INDEX "content_drafts_platform_idx" ON "content_drafts" USING btree ("target_platform");--> statement-breakpoint
CREATE INDEX "content_drafts_generation_batch_idx" ON "content_drafts" USING btree ("generation_batch_id");