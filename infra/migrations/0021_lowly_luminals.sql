CREATE TYPE "public"."research_radar_task_status" AS ENUM('open', 'completed', 'dismissed');--> statement-breakpoint
CREATE TYPE "public"."research_radar_task_type" AS ENUM('learning', 'research');--> statement-breakpoint
CREATE TABLE "research_radar_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"research_radar_item_id" uuid NOT NULL,
	"task_type" "research_radar_task_type" NOT NULL,
	"status" "research_radar_task_status" DEFAULT 'open' NOT NULL,
	"title" varchar(240) NOT NULL,
	"instructions" text NOT NULL,
	"topic_id" uuid,
	"gap_queue_item_id" uuid,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "research_radar_tasks" ADD CONSTRAINT "research_radar_tasks_research_radar_item_id_research_radar_items_id_fk" FOREIGN KEY ("research_radar_item_id") REFERENCES "public"."research_radar_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_radar_tasks" ADD CONSTRAINT "research_radar_tasks_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_radar_tasks" ADD CONSTRAINT "research_radar_tasks_gap_queue_item_id_gap_queue_items_id_fk" FOREIGN KEY ("gap_queue_item_id") REFERENCES "public"."gap_queue_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "research_radar_tasks_radar_item_idx" ON "research_radar_tasks" USING btree ("research_radar_item_id");--> statement-breakpoint
CREATE INDEX "research_radar_tasks_task_type_idx" ON "research_radar_tasks" USING btree ("task_type");--> statement-breakpoint
CREATE INDEX "research_radar_tasks_status_idx" ON "research_radar_tasks" USING btree ("status");--> statement-breakpoint
CREATE INDEX "research_radar_tasks_topic_idx" ON "research_radar_tasks" USING btree ("topic_id");--> statement-breakpoint
CREATE INDEX "research_radar_tasks_gap_queue_idx" ON "research_radar_tasks" USING btree ("gap_queue_item_id");