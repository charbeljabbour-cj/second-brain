CREATE TYPE "public"."topic_alias_source" AS ENUM('owner', 'ai', 'observed', 'system');--> statement-breakpoint
CREATE TYPE "public"."topic_canonical_status" AS ENUM('candidate', 'canonical', 'frozen', 'merged');--> statement-breakpoint
CREATE TYPE "public"."topic_mention_resolution_type" AS ENUM('same_topic', 'alias_of', 'narrower_than', 'broader_than', 'related_to', 'close_match', 'new_topic', 'needs_review');--> statement-breakpoint
CREATE TYPE "public"."topic_relation_type" AS ENUM('alias_of', 'narrower_than', 'broader_than', 'related_to', 'close_match');--> statement-breakpoint
CREATE TABLE "topic_aliases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"topic_id" uuid NOT NULL,
	"label" varchar(240) NOT NULL,
	"normalized_label" varchar(240) NOT NULL,
	"source" "topic_alias_source" DEFAULT 'observed' NOT NULL,
	"confidence" real DEFAULT 1 NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "topic_mentions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" varchar(255) NOT NULL,
	"source_profile_id" uuid,
	"raw_label" varchar(240) NOT NULL,
	"normalized_label" varchar(240) NOT NULL,
	"resolved_topic_id" uuid NOT NULL,
	"observed_topic_id" uuid,
	"resolution_type" "topic_mention_resolution_type" NOT NULL,
	"confidence" real DEFAULT 1 NOT NULL,
	"method" varchar(100) DEFAULT 'topic_resolver' NOT NULL,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "topic_relations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"source_topic_id" uuid NOT NULL,
	"target_topic_id" uuid NOT NULL,
	"relation_type" "topic_relation_type" NOT NULL,
	"confidence" real DEFAULT 1 NOT NULL,
	"method" varchar(100) DEFAULT 'manual' NOT NULL,
	"evidence" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "topics" ADD COLUMN "canonical_status" "topic_canonical_status" DEFAULT 'candidate' NOT NULL;--> statement-breakpoint
ALTER TABLE "topic_aliases" ADD CONSTRAINT "topic_aliases_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_mentions" ADD CONSTRAINT "topic_mentions_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_mentions" ADD CONSTRAINT "topic_mentions_source_profile_id_source_profiles_id_fk" FOREIGN KEY ("source_profile_id") REFERENCES "public"."source_profiles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_mentions" ADD CONSTRAINT "topic_mentions_resolved_topic_id_topics_id_fk" FOREIGN KEY ("resolved_topic_id") REFERENCES "public"."topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_mentions" ADD CONSTRAINT "topic_mentions_observed_topic_id_topics_id_fk" FOREIGN KEY ("observed_topic_id") REFERENCES "public"."topics"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_relations" ADD CONSTRAINT "topic_relations_source_topic_id_topics_id_fk" FOREIGN KEY ("source_topic_id") REFERENCES "public"."topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_relations" ADD CONSTRAINT "topic_relations_target_topic_id_topics_id_fk" FOREIGN KEY ("target_topic_id") REFERENCES "public"."topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "topic_aliases_topic_label_idx" ON "topic_aliases" USING btree ("topic_id","normalized_label");--> statement-breakpoint
CREATE INDEX "topic_aliases_normalized_label_idx" ON "topic_aliases" USING btree ("normalized_label");--> statement-breakpoint
CREATE INDEX "topic_aliases_topic_idx" ON "topic_aliases" USING btree ("topic_id");--> statement-breakpoint
CREATE UNIQUE INDEX "topic_mentions_document_label_topic_idx" ON "topic_mentions" USING btree ("document_id","normalized_label","resolved_topic_id");--> statement-breakpoint
CREATE INDEX "topic_mentions_document_idx" ON "topic_mentions" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "topic_mentions_resolved_topic_idx" ON "topic_mentions" USING btree ("resolved_topic_id");--> statement-breakpoint
CREATE INDEX "topic_mentions_observed_topic_idx" ON "topic_mentions" USING btree ("observed_topic_id");--> statement-breakpoint
CREATE INDEX "topic_mentions_resolution_type_idx" ON "topic_mentions" USING btree ("resolution_type");--> statement-breakpoint
CREATE UNIQUE INDEX "topic_relations_source_target_type_idx" ON "topic_relations" USING btree ("source_topic_id","target_topic_id","relation_type");--> statement-breakpoint
CREATE INDEX "topic_relations_source_idx" ON "topic_relations" USING btree ("source_topic_id");--> statement-breakpoint
CREATE INDEX "topic_relations_target_idx" ON "topic_relations" USING btree ("target_topic_id");--> statement-breakpoint
CREATE INDEX "topic_relations_type_idx" ON "topic_relations" USING btree ("relation_type");--> statement-breakpoint
CREATE INDEX "topics_canonical_status_idx" ON "topics" USING btree ("canonical_status");