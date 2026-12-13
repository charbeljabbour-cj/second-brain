CREATE TYPE "public"."gap_queue_automation_safety" AS ENUM('auto_runnable', 'manual_required', 'blocked');--> statement-breakpoint
CREATE TYPE "public"."gap_queue_event_type" AS ENUM('created', 'status_changed', 'resolved', 'dismissed', 'deferred', 'reopened');--> statement-breakpoint
CREATE TYPE "public"."gap_queue_status" AS ENUM('open', 'deferred', 'resolved', 'dismissed');--> statement-breakpoint
CREATE TABLE "gap_queue_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"gap_queue_item_id" uuid NOT NULL,
	"event_type" "gap_queue_event_type" NOT NULL,
	"from_status" "gap_queue_status",
	"to_status" "gap_queue_status",
	"reason" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gap_queue_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_profile_id" uuid NOT NULL,
	"document_id" varchar(255) NOT NULL,
	"gap_type" varchar(160) NOT NULL,
	"reason" text NOT NULL,
	"automation_safety" "gap_queue_automation_safety" NOT NULL,
	"status" "gap_queue_status" DEFAULT 'open' NOT NULL,
	"priority" integer DEFAULT 0 NOT NULL,
	"priority_factors" jsonb NOT NULL,
	"automation_metadata" jsonb NOT NULL,
	"deferred_until" timestamp with time zone,
	"resolved_at" timestamp with time zone,
	"dismissed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gap_queue_events" ADD CONSTRAINT "gap_queue_events_gap_queue_item_id_gap_queue_items_id_fk" FOREIGN KEY ("gap_queue_item_id") REFERENCES "public"."gap_queue_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gap_queue_items" ADD CONSTRAINT "gap_queue_items_source_profile_id_source_profiles_id_fk" FOREIGN KEY ("source_profile_id") REFERENCES "public"."source_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gap_queue_items" ADD CONSTRAINT "gap_queue_items_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gap_queue_events_item_idx" ON "gap_queue_events" USING btree ("gap_queue_item_id");--> statement-breakpoint
CREATE INDEX "gap_queue_events_type_idx" ON "gap_queue_events" USING btree ("event_type");--> statement-breakpoint
CREATE INDEX "gap_queue_events_created_at_idx" ON "gap_queue_events" USING btree ("created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "gap_queue_items_source_gap_idx" ON "gap_queue_items" USING btree ("source_profile_id","gap_type","reason");--> statement-breakpoint
CREATE INDEX "gap_queue_items_source_profile_idx" ON "gap_queue_items" USING btree ("source_profile_id");--> statement-breakpoint
CREATE INDEX "gap_queue_items_document_idx" ON "gap_queue_items" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "gap_queue_items_status_idx" ON "gap_queue_items" USING btree ("status");--> statement-breakpoint
CREATE INDEX "gap_queue_items_automation_safety_idx" ON "gap_queue_items" USING btree ("automation_safety");--> statement-breakpoint
CREATE INDEX "gap_queue_items_priority_idx" ON "gap_queue_items" USING btree ("priority");