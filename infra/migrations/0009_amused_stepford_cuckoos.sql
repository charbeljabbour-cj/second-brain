CREATE TYPE "public"."claim_review_event_type" AS ENUM('trust_state_changed', 'claims_merged');--> statement-breakpoint
CREATE TABLE "claim_review_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"claim_id" uuid NOT NULL,
	"event_type" "claim_review_event_type" NOT NULL,
	"actor_id" varchar(255) NOT NULL,
	"previous_trust_state" "claim_trust_state",
	"new_trust_state" "claim_trust_state",
	"merged_from_claim_id" uuid,
	"merged_into_claim_id" uuid,
	"reason" text NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "claim_review_events" ADD CONSTRAINT "claim_review_events_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_review_events" ADD CONSTRAINT "claim_review_events_merged_from_claim_id_claims_id_fk" FOREIGN KEY ("merged_from_claim_id") REFERENCES "public"."claims"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_review_events" ADD CONSTRAINT "claim_review_events_merged_into_claim_id_claims_id_fk" FOREIGN KEY ("merged_into_claim_id") REFERENCES "public"."claims"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claim_review_events_claim_idx" ON "claim_review_events" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "claim_review_events_actor_idx" ON "claim_review_events" USING btree ("actor_id");--> statement-breakpoint
CREATE INDEX "claim_review_events_type_idx" ON "claim_review_events" USING btree ("event_type");--> statement-breakpoint
CREATE INDEX "claim_review_events_created_at_idx" ON "claim_review_events" USING btree ("created_at");