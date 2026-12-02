ALTER TABLE "personal_tokens" ADD COLUMN "can_read_money" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "personal_tokens" ADD COLUMN "expires_at" timestamp with time zone;