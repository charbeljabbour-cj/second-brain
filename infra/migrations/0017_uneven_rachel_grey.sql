CREATE TYPE "public"."content_series_item_type" AS ENUM('content_idea', 'content_draft');--> statement-breakpoint
CREATE TYPE "public"."content_series_status" AS ENUM('planned', 'active', 'paused', 'completed', 'archived');--> statement-breakpoint
CREATE TABLE "content_series" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(240) NOT NULL,
	"thesis" text NOT NULL,
	"arc" text NOT NULL,
	"audience" "content_audience" NOT NULL,
	"platform_mix" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"status" "content_series_status" DEFAULT 'active' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "content_series_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content_series_id" uuid NOT NULL,
	"item_type" "content_series_item_type" NOT NULL,
	"item_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"planned_angle" "content_angle_type",
	"note" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "content_series_items" ADD CONSTRAINT "content_series_items_content_series_id_content_series_id_fk" FOREIGN KEY ("content_series_id") REFERENCES "public"."content_series"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_series_status_idx" ON "content_series" USING btree ("status");--> statement-breakpoint
CREATE INDEX "content_series_audience_idx" ON "content_series" USING btree ("audience");--> statement-breakpoint
CREATE INDEX "content_series_updated_at_idx" ON "content_series" USING btree ("updated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "content_series_items_source_unique_idx" ON "content_series_items" USING btree ("item_type","item_id");--> statement-breakpoint
CREATE UNIQUE INDEX "content_series_items_position_idx" ON "content_series_items" USING btree ("content_series_id","position");--> statement-breakpoint
CREATE INDEX "content_series_items_series_idx" ON "content_series_items" USING btree ("content_series_id");--> statement-breakpoint
CREATE INDEX "content_series_items_item_idx" ON "content_series_items" USING btree ("item_type","item_id");