CREATE TABLE "topic_page_claim_links" (
	"topic_page_id" uuid NOT NULL,
	"claim_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "topic_page_claim_links_topic_page_id_claim_id_pk" PRIMARY KEY("topic_page_id","claim_id")
);
--> statement-breakpoint
CREATE TABLE "topic_page_insight_links" (
	"topic_page_id" uuid NOT NULL,
	"insight_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "topic_page_insight_links_topic_page_id_insight_id_pk" PRIMARY KEY("topic_page_id","insight_id")
);
--> statement-breakpoint
CREATE TABLE "topic_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"topic_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"title" varchar(240) NOT NULL,
	"summary" text NOT NULL,
	"structured_content" jsonb NOT NULL,
	"rendered_markdown" text NOT NULL,
	"source_quality_status" jsonb NOT NULL,
	"model_id" varchar(100) NOT NULL,
	"prompt_version" varchar(80) NOT NULL,
	"generation_input_hash" varchar(64) NOT NULL,
	"generated_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "topics" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"title" varchar(240) NOT NULL,
	"slug" varchar(240) NOT NULL,
	"description" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "topic_page_claim_links" ADD CONSTRAINT "topic_page_claim_links_topic_page_id_topic_pages_id_fk" FOREIGN KEY ("topic_page_id") REFERENCES "public"."topic_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_page_claim_links" ADD CONSTRAINT "topic_page_claim_links_claim_id_claims_id_fk" FOREIGN KEY ("claim_id") REFERENCES "public"."claims"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_page_insight_links" ADD CONSTRAINT "topic_page_insight_links_topic_page_id_topic_pages_id_fk" FOREIGN KEY ("topic_page_id") REFERENCES "public"."topic_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_page_insight_links" ADD CONSTRAINT "topic_page_insight_links_insight_id_synthesis_insights_id_fk" FOREIGN KEY ("insight_id") REFERENCES "public"."synthesis_insights"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "topic_pages" ADD CONSTRAINT "topic_pages_topic_id_topics_id_fk" FOREIGN KEY ("topic_id") REFERENCES "public"."topics"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "topic_page_claim_links_claim_idx" ON "topic_page_claim_links" USING btree ("claim_id");--> statement-breakpoint
CREATE INDEX "topic_page_insight_links_insight_idx" ON "topic_page_insight_links" USING btree ("insight_id");--> statement-breakpoint
CREATE UNIQUE INDEX "topic_pages_topic_version_idx" ON "topic_pages" USING btree ("topic_id","version");--> statement-breakpoint
CREATE INDEX "topic_pages_topic_idx" ON "topic_pages" USING btree ("topic_id");--> statement-breakpoint
CREATE INDEX "topic_pages_generated_at_idx" ON "topic_pages" USING btree ("generated_at");--> statement-breakpoint
CREATE UNIQUE INDEX "topics_slug_idx" ON "topics" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "topics_title_idx" ON "topics" USING btree ("title");