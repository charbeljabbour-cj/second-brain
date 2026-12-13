CREATE TYPE "public"."content_draft_version_source" AS ENUM('generated', 'edited', 'regenerated');--> statement-breakpoint
CREATE TABLE "content_draft_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content_draft_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"title" varchar(240) NOT NULL,
	"body" text NOT NULL,
	"status" "content_draft_status" NOT NULL,
	"source" "content_draft_version_source" NOT NULL,
	"actor_id" varchar(120),
	"change_summary" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "content_draft_versions" ADD CONSTRAINT "content_draft_versions_content_draft_id_content_drafts_id_fk" FOREIGN KEY ("content_draft_id") REFERENCES "public"."content_drafts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
INSERT INTO "content_draft_versions" (
	"content_draft_id",
	"version",
	"title",
	"body",
	"status",
	"source",
	"actor_id",
	"change_summary",
	"metadata",
	"created_at"
)
SELECT
	"id",
	1,
	"title",
	"body",
	"status",
	CASE
		WHEN "metadata" ? 'regeneratedFromDraftId' THEN 'regenerated'::"content_draft_version_source"
		ELSE 'generated'::"content_draft_version_source"
	END,
	NULLIF("metadata" ->> 'actorId', ''),
	CASE
		WHEN "metadata" ? 'regeneratedFromDraftId' THEN 'Regenerated draft snapshot.'
		ELSE 'Initial generated draft.'
	END,
	jsonb_build_object(
		'generationBatchId', "generation_batch_id",
		'modelId', "model_id",
		'promptVersion', "prompt_version"
	),
	"created_at"
FROM "content_drafts";--> statement-breakpoint
CREATE UNIQUE INDEX "content_draft_versions_draft_version_idx" ON "content_draft_versions" USING btree ("content_draft_id","version");--> statement-breakpoint
CREATE INDEX "content_draft_versions_draft_idx" ON "content_draft_versions" USING btree ("content_draft_id");--> statement-breakpoint
CREATE INDEX "content_draft_versions_source_idx" ON "content_draft_versions" USING btree ("source");
