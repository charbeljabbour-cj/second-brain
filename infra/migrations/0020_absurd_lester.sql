CREATE TYPE "public"."research_radar_domain" AS ENUM('ai', 'software_development', 'it', 'cybersecurity', 'digital_transformation', 'other_technology');--> statement-breakpoint
CREATE TYPE "public"."research_radar_mapping_status" AS ENUM('unmapped', 'weak', 'mapped', 'strong');--> statement-breakpoint
CREATE TYPE "public"."research_radar_source" AS ENUM('manual', 'csv_import', 'feed_import');--> statement-breakpoint
CREATE TYPE "public"."research_radar_status" AS ENUM('new', 'saved', 'dismissed');--> statement-breakpoint
CREATE TABLE "research_radar_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source" "research_radar_source" DEFAULT 'manual' NOT NULL,
	"status" "research_radar_status" DEFAULT 'new' NOT NULL,
	"domain" "research_radar_domain" NOT NULL,
	"title" varchar(240) NOT NULL,
	"summary" text NOT NULL,
	"url" text,
	"observed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"topic_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"claim_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"evidence_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"open_question_ids" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"mapping_status" "research_radar_mapping_status" DEFAULT 'unmapped' NOT NULL,
	"mapping_confidence" real DEFAULT 0 NOT NULL,
	"content_planning_eligible" boolean DEFAULT false NOT NULL,
	"grounding_summary" text DEFAULT '' NOT NULL,
	"owner_note" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "research_radar_status_idx" ON "research_radar_items" USING btree ("status");--> statement-breakpoint
CREATE INDEX "research_radar_domain_idx" ON "research_radar_items" USING btree ("domain");--> statement-breakpoint
CREATE INDEX "research_radar_mapping_status_idx" ON "research_radar_items" USING btree ("mapping_status");--> statement-breakpoint
CREATE INDEX "research_radar_planning_eligible_idx" ON "research_radar_items" USING btree ("content_planning_eligible");--> statement-breakpoint
CREATE INDEX "research_radar_observed_idx" ON "research_radar_items" USING btree ("observed_at");