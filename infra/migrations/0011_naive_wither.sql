CREATE TYPE "public"."topic_page_freshness_status" AS ENUM('fresh', 'stale', 'refreshing', 'failed');--> statement-breakpoint
CREATE TYPE "public"."topic_page_generation_trigger" AS ENUM('on_demand', 'manual_refresh', 'workflow_refresh');--> statement-breakpoint
ALTER TABLE "topic_pages" ADD COLUMN "generation_trigger" "topic_page_generation_trigger" DEFAULT 'on_demand' NOT NULL;--> statement-breakpoint
ALTER TABLE "topic_pages" ADD COLUMN "refresh_reason" text DEFAULT 'Generated on demand.' NOT NULL;--> statement-breakpoint
ALTER TABLE "topic_pages" ADD COLUMN "previous_page_id" uuid;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "strategic_pinned" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "user_interest_score" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "creator_relevance_score" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "high_value_score" real DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "high_value_signals" jsonb DEFAULT '{"sourceDensity":0,"userInterest":0,"freshness":0,"creatorRelevance":0,"strategicPin":false}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "is_high_value" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "freshness_status" "topic_page_freshness_status" DEFAULT 'fresh' NOT NULL;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "stale_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "stale_reason" text;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "last_refresh_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "last_refresh_reason" text;--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "next_refresh_after" timestamp with time zone;