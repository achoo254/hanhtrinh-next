CREATE TABLE "art_ai_keys" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"provider" text NOT NULL,
	"key_sealed" text NOT NULL,
	"last4" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "art_ai_keys_provider_allowed" CHECK ("art_ai_keys"."provider" in ('openai', 'gemini'))
);
--> statement-breakpoint
ALTER TABLE "art_jobs" DROP CONSTRAINT "art_jobs_status_allowed";--> statement-breakpoint
DROP INDEX "art_jobs_queue_idx";--> statement-breakpoint
ALTER TABLE "art_jobs" ADD COLUMN "engine" text DEFAULT 'pc' NOT NULL;--> statement-breakpoint
ALTER TABLE "art_ai_keys" ADD CONSTRAINT "art_ai_keys_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "art_jobs_queue_idx" ON "art_jobs" USING btree ("status","engine","created_at");--> statement-breakpoint
ALTER TABLE "art_jobs" ADD CONSTRAINT "art_jobs_engine_allowed" CHECK ("art_jobs"."engine" in ('pc', 'openai', 'gemini', 'upload'));--> statement-breakpoint
ALTER TABLE "art_jobs" ADD CONSTRAINT "art_jobs_clip_on_pc" CHECK ("art_jobs"."kind" = 'image' or "art_jobs"."engine" = 'pc');--> statement-breakpoint
ALTER TABLE "art_jobs" ADD CONSTRAINT "art_jobs_status_allowed" CHECK ("art_jobs"."status" in ('pending', 'working', 'done', 'failed', 'replaced'));