ALTER TYPE "public"."topic_mention_resolution_type" ADD VALUE 'contradicts' BEFORE 'new_topic';--> statement-breakpoint
ALTER TYPE "public"."topic_relation_type" ADD VALUE 'contradicts';