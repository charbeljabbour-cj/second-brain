CREATE TABLE "ai_model_settings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"task_key" varchar(120) NOT NULL,
	"model_id" varchar(255) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "ai_model_settings_task_key_idx" ON "ai_model_settings" USING btree ("task_key");--> statement-breakpoint
CREATE INDEX "ai_model_settings_model_id_idx" ON "ai_model_settings" USING btree ("model_id");