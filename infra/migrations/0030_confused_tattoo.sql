CREATE TYPE "public"."source_asset_type" AS ENUM('figure', 'chart', 'table', 'page_image', 'video_keyframe');--> statement-breakpoint
CREATE TABLE "source_assets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" varchar(255) NOT NULL,
	"asset_type" "source_asset_type" NOT NULL,
	"storage_key" text NOT NULL,
	"content_type" varchar(120) NOT NULL,
	"size_bytes" integer NOT NULL,
	"checksum" varchar(64) NOT NULL,
	"width" integer,
	"height" integer,
	"page_number" integer,
	"bbox" jsonb,
	"caption" text,
	"nearby_text" text,
	"text_content" text,
	"provider" varchar(80) NOT NULL,
	"provider_asset_url" text,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "video_scenes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"document_id" varchar(255) NOT NULL,
	"scene_index" integer NOT NULL,
	"source_url" text NOT NULL,
	"source_platform" varchar(80) NOT NULL,
	"start_sec" real NOT NULL,
	"end_sec" real NOT NULL,
	"embedding_type" varchar(40) NOT NULL,
	"embedding_model" varchar(120) NOT NULL,
	"thumbnail_asset_id" uuid,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "source_assets" ADD CONSTRAINT "source_assets_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_scenes" ADD CONSTRAINT "video_scenes_document_id_documents_id_fk" FOREIGN KEY ("document_id") REFERENCES "public"."documents"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "video_scenes" ADD CONSTRAINT "video_scenes_thumbnail_asset_id_source_assets_id_fk" FOREIGN KEY ("thumbnail_asset_id") REFERENCES "public"."source_assets"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "source_assets_document_storage_key_idx" ON "source_assets" USING btree ("document_id","storage_key");--> statement-breakpoint
CREATE INDEX "source_assets_document_idx" ON "source_assets" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "source_assets_type_idx" ON "source_assets" USING btree ("asset_type");--> statement-breakpoint
CREATE INDEX "source_assets_checksum_idx" ON "source_assets" USING btree ("checksum");--> statement-breakpoint
CREATE UNIQUE INDEX "video_scenes_document_scene_idx" ON "video_scenes" USING btree ("document_id","scene_index");--> statement-breakpoint
CREATE INDEX "video_scenes_document_idx" ON "video_scenes" USING btree ("document_id");--> statement-breakpoint
CREATE INDEX "video_scenes_source_platform_idx" ON "video_scenes" USING btree ("source_platform");