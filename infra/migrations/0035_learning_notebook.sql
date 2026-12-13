CREATE TABLE "notebook_entries" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner" text NOT NULL,
	"kind" varchar(24) NOT NULL,
	"reference" text NOT NULL,
	"title" text NOT NULL,
	"body" text NOT NULL,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "notebook_owner_kind_time" ON "notebook_entries" USING btree ("owner","kind","created_at");--> statement-breakpoint
CREATE INDEX "notebook_owner_reference_time" ON "notebook_entries" USING btree ("owner","reference","created_at");