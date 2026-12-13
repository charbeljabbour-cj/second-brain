CREATE TYPE "public"."claim_trust_state" AS ENUM('draft', 'supported', 'reviewed', 'weak', 'conflicted', 'deprecated');--> statement-breakpoint
CREATE TYPE "public"."evidence_extraction_method" AS ENUM('ai_extracted', 'manual', 'imported');--> statement-breakpoint
CREATE TABLE "claim_evidence_links" (
	"claim_id" uuid NOT NULL,
	"evidence_id" uuid NOT NULL,
	"support_role" varchar(40) DEFAULT 'supports' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "claim_evidence_links_claim_id_evidence_id_pk" PRIMARY KEY("claim_id","evidence_id")
);
--> statement-breakpoint
CREATE TABLE "claims" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_profile_id" uuid NOT NULL,
	"document_id" varchar(255) NOT NULL,
	"statement" text NOT NULL,
	"trust_state" "claim_trust_state" DEFAULT 'draft' NOT NULL,
	"confidence" real NOT NULL,
	"source_coverage" jsonb NOT NULL,
	"model_id" varchar(100) NOT NULL,
	"prompt_version" varchar(80) NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "evidence_records" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_profile_id" uuid NOT NULL,
	"document_id" varchar(255) NOT NULL,
	"modality" "modality" NOT NULL,
	"excerpt" text NOT NULL,
	"location" jsonb NOT NULL,
	"extraction_method" "evidence_extraction_method" NOT NULL,
	"confidence" real NOT NULL,
	"model_id" varchar(100) NOT NULL,
	"prompt_version" varchar(80) NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "claim_evidence_links" ADD CONSTRAINT "claim_evidence_links_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_evidence_links" ADD CONSTRAINT "claim_evidence_links_evidence_id_evidence_records_id_fk" FOREIGN KEY ("evidence_id") REFERENCES "public"."evidence_records"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_source_profile_id_source_profiles_id_fk" FOREIGN KEY ("source_profile_id") REFERENCES "public"."source_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_records" ADD CONSTRAINT "evidence_records_source_profile_id_source_profiles_id_fk" FOREIGN KEY ("source_profile_id") REFERENCES "public"."source_profiles"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evidence_records" ADD CONSTRAINT "evidence_records_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claim_evidence_links_evidence_idx" ON "claim_evidence_links" USING btree ("evidence_id");--> statement-breakpoint
CREATE INDEX "claims_source_profile_idx" ON "claims" USING btree ("source_profile_id");--> statement-breakpoint
CREATE INDEX "claims_document_idx" ON "claims" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "claims_trust_state_idx" ON "claims" USING btree ("trust_state");--> statement-breakpoint
CREATE INDEX "claims_created_at_idx" ON "claims" USING btree ("created_at");--> statement-breakpoint
CREATE INDEX "evidence_records_source_profile_idx" ON "evidence_records" USING btree ("source_profile_id");--> statement-breakpoint
CREATE INDEX "evidence_records_document_idx" ON "evidence_records" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "evidence_records_extraction_method_idx" ON "evidence_records" USING btree ("extraction_method");--> statement-breakpoint
CREATE INDEX "evidence_records_created_at_idx" ON "evidence_records" USING btree ("created_at");