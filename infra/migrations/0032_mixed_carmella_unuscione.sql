CREATE TYPE "public"."content_draft_refinement_role" AS ENUM('user', 'assistant');--> statement-breakpoint
CREATE TABLE "content_draft_refinement_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"content_draft_id" uuid NOT NULL,
	"role" "content_draft_refinement_role" NOT NULL,
	"content" text NOT NULL,
	"proposed_title" varchar(240),
	"proposed_body" text,
	"model_id" varchar(100),
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "content_draft_refinement_messages" ADD CONSTRAINT "content_draft_refinement_messages_content_draft_id_content_drafts_id_fk" FOREIGN KEY ("content_draft_id") REFERENCES "public"."content_drafts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "content_draft_refinement_messages_draft_idx" ON "content_draft_refinement_messages" USING btree ("content_draft_id","created_at");