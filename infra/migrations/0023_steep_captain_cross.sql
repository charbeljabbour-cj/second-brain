CREATE TYPE "public"."publishing_platform_connection_status" AS ENUM('connected', 'missing_credentials', 'disabled', 'auth_failed');--> statement-breakpoint
CREATE TABLE "publishing_platform_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platform" "content_draft_platform" NOT NULL,
	"account_key" varchar(120) NOT NULL,
	"display_name" varchar(180) NOT NULL,
	"external_account_id" varchar(180),
	"connection_status" "publishing_platform_connection_status" DEFAULT 'missing_credentials' NOT NULL,
	"can_post" boolean DEFAULT false NOT NULL,
	"credential_source" varchar(80) DEFAULT 'deployment_secret' NOT NULL,
	"missing_credential_keys" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"capabilities" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"last_checked_at" timestamp with time zone,
	"last_error_kind" varchar(80),
	"last_error_message" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "publishing_platform_accounts_platform_key_idx" ON "publishing_platform_accounts" USING btree ("platform","account_key");--> statement-breakpoint
CREATE INDEX "publishing_platform_accounts_platform_idx" ON "publishing_platform_accounts" USING btree ("platform");--> statement-breakpoint
CREATE INDEX "publishing_platform_accounts_status_idx" ON "publishing_platform_accounts" USING btree ("connection_status");