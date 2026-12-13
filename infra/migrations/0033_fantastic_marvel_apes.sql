CREATE TYPE "public"."research_radar_platform" AS ENUM('x', 'linkedin', 'web');--> statement-breakpoint
CREATE TYPE "public"."research_radar_run_status" AS ENUM('queued', 'running', 'completed', 'partial', 'failed', 'cancelled');--> statement-breakpoint
CREATE TYPE "public"."research_radar_run_trigger" AS ENUM('manual', 'scheduled');--> statement-breakpoint
CREATE TYPE "public"."research_radar_schedule_cadence" AS ENUM('daily', 'weekly', 'interval');--> statement-breakpoint
ALTER TYPE "public"."research_radar_source" ADD VALUE 'ai_research';--> statement-breakpoint
CREATE TABLE "research_radar_item_observations" (
	"item_id" uuid NOT NULL,
	"observation_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "research_radar_item_observations_item_id_observation_id_pk" PRIMARY KEY("item_id","observation_id")
);
--> statement-breakpoint
CREATE TABLE "research_radar_observations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform" "research_radar_platform" NOT NULL,
	"external_id" varchar(512) NOT NULL,
	"url" text NOT NULL,
	"title" varchar(500) NOT NULL,
	"excerpt" text NOT NULL,
	"author" varchar(255),
	"published_at" timestamp with time zone,
	"metrics" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "research_radar_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(120) NOT NULL,
	"scope" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "research_radar_run_observations" (
	"run_id" uuid NOT NULL,
	"observation_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "research_radar_run_observations_run_id_observation_id_pk" PRIMARY KEY("run_id","observation_id")
);
--> statement-breakpoint
CREATE TABLE "research_radar_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid,
	"schedule_id" uuid,
	"trigger" "research_radar_run_trigger" NOT NULL,
	"status" "research_radar_run_status" DEFAULT 'queued' NOT NULL,
	"scope" jsonb NOT NULL,
	"deduplication_key" varchar(255) NOT NULL,
	"model_id" varchar(255),
	"started_at" timestamp with time zone,
	"finished_at" timestamp with time zone,
	"candidate_count" integer DEFAULT 0 NOT NULL,
	"created_item_count" integer DEFAULT 0 NOT NULL,
	"duplicate_count" integer DEFAULT 0 NOT NULL,
	"observation_count" integer DEFAULT 0 NOT NULL,
	"error_message" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "research_radar_schedules" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"profile_id" uuid NOT NULL,
	"name" varchar(120) NOT NULL,
	"cadence" "research_radar_schedule_cadence" NOT NULL,
	"interval_days" integer,
	"weekdays" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"local_time" varchar(5) NOT NULL,
	"timezone" varchar(80) NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"next_run_at" timestamp with time zone NOT NULL,
	"last_run_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "research_radar_items" ADD COLUMN "deduplication_key" varchar(512);--> statement-breakpoint
ALTER TABLE "research_radar_item_observations" ADD CONSTRAINT "research_radar_item_observations_item_id_research_radar_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."research_radar_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_radar_item_observations" ADD CONSTRAINT "research_radar_item_observations_observation_id_research_radar_observations_id_fk" FOREIGN KEY ("observation_id") REFERENCES "public"."research_radar_observations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_radar_run_observations" ADD CONSTRAINT "research_radar_run_observations_run_id_research_radar_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."research_radar_runs"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_radar_run_observations" ADD CONSTRAINT "research_radar_run_observations_observation_id_research_radar_observations_id_fk" FOREIGN KEY ("observation_id") REFERENCES "public"."research_radar_observations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_radar_runs" ADD CONSTRAINT "research_radar_runs_profile_id_research_radar_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."research_radar_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_radar_runs" ADD CONSTRAINT "research_radar_runs_schedule_id_research_radar_schedules_id_fk" FOREIGN KEY ("schedule_id") REFERENCES "public"."research_radar_schedules"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "research_radar_schedules" ADD CONSTRAINT "research_radar_schedules_profile_id_research_radar_profiles_id_fk" FOREIGN KEY ("profile_id") REFERENCES "public"."research_radar_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "research_radar_observation_external_idx" ON "research_radar_observations" USING btree ("platform","external_id");--> statement-breakpoint
CREATE INDEX "research_radar_observation_published_idx" ON "research_radar_observations" USING btree ("published_at");--> statement-breakpoint
CREATE UNIQUE INDEX "research_radar_run_deduplication_key_idx" ON "research_radar_runs" USING btree ("deduplication_key");--> statement-breakpoint
CREATE INDEX "research_radar_run_status_idx" ON "research_radar_runs" USING btree ("status");--> statement-breakpoint
CREATE INDEX "research_radar_run_created_idx" ON "research_radar_runs" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "research_radar_run_schedule_idx" ON "research_radar_runs" USING btree ("schedule_id");--> statement-breakpoint
CREATE INDEX "research_radar_schedule_due_idx" ON "research_radar_schedules" USING btree ("enabled","next_run_at");--> statement-breakpoint
CREATE INDEX "research_radar_schedule_profile_idx" ON "research_radar_schedules" USING btree ("profile_id");--> statement-breakpoint
CREATE UNIQUE INDEX "research_radar_deduplication_key_idx" ON "research_radar_items" USING btree ("deduplication_key");