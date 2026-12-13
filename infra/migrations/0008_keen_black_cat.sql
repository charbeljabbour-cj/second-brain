CREATE TYPE "public"."open_question_status" AS ENUM('open', 'resolved', 'dismissed');--> statement-breakpoint
CREATE TYPE "public"."synthesis_insight_type" AS ENUM('example', 'open_question', 'tension');--> statement-breakpoint
CREATE TYPE "public"."tension_kind" AS ENUM('disagreement', 'tradeoff', 'contradiction', 'competing_frame');--> statement-breakpoint
CREATE TABLE "synthesis_insight_claim_links" (
	"insight_id" uuid NOT NULL,
	"claim_id" uuid NOT NULL,
	"relation_type" varchar(40) DEFAULT 'related' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "synthesis_insight_claim_links_insight_id_claim_id_pk" PRIMARY KEY("insight_id","claim_id")
);
--> statement-breakpoint
CREATE TABLE "synthesis_insight_evidence_links" (
	"insight_id" uuid NOT NULL,
	"evidence_id" uuid NOT NULL,
	"support_role" varchar(40) DEFAULT 'supports' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "synthesis_insight_evidence_links_insight_id_evidence_id_pk" PRIMARY KEY("insight_id","evidence_id")
);
--> statement-breakpoint
CREATE TABLE "synthesis_insights" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"insight_type" "synthesis_insight_type" NOT NULL,
	"source_profile_id" uuid NOT NULL,
	"document_id" varchar(255) NOT NULL,
	"text" text NOT NULL,
	"topic_labels" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"confidence" real NOT NULL,
	"source_coverage" jsonb NOT NULL,
	"model_id" varchar(100) NOT NULL,
	"prompt_version" varchar(80) NOT NULL,
	"tension_kind" "tension_kind",
	"frame_a" text,
	"frame_b" text,
	"open_question_status" "open_question_status",
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "synthesis_insight_claim_links" ADD CONSTRAINT "synthesis_insight_claim_links_insight_id_synthesis_insights_id_fk" FOREIGN KEY ("insight_id") REFERENCES "public"."synthesis_insights"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "synthesis_insight_claim_links" ADD CONSTRAINT "synthesis_insight_claim_links_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "synthesis_insight_evidence_links" ADD CONSTRAINT "synthesis_insight_evidence_links_insight_id_synthesis_insights_id_fk" FOREIGN KEY ("insight_id") REFERENCES "public"."synthesis_insights"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "synthesis_insight_evidence_links" ADD CONSTRAINT "synthesis_insight_evidence_links_evidence_id_evidence_records_id_fk" FOREIGN KEY ("evidence_id") REFERENCES "public"."evidence_records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "synthesis_insights" ADD CONSTRAINT "synthesis_insights_source_profile_id_source_profiles_id_fk" FOREIGN KEY ("source_profile_id") REFERENCES "public"."source_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "synthesis_insights" ADD CONSTRAINT "synthesis_insights_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "synthesis_insight_claim_links_claim_idx" ON "synthesis_insight_claim_links" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "synthesis_insight_evidence_links_evidence_idx" ON "synthesis_insight_evidence_links" USING btree ("evidence_id");--> statement-breakpoint
CREATE INDEX "synthesis_insights_type_idx" ON "synthesis_insights" USING btree ("insight_type");--> statement-breakpoint
CREATE INDEX "synthesis_insights_source_profile_idx" ON "synthesis_insights" USING btree ("source_profile_id");--> statement-breakpoint
CREATE INDEX "synthesis_insights_document_idx" ON "synthesis_insights" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "synthesis_insights_created_at_idx" ON "synthesis_insights" USING btree ("created_at");