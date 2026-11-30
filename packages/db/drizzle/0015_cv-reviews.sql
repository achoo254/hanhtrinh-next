CREATE TABLE "cv_reviews" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"approved" jsonb,
	"approved_at" timestamp with time zone,
	"banned_terms" jsonb DEFAULT '[]'::jsonb NOT NULL
);
--> statement-breakpoint
ALTER TABLE "position_achievements" ADD COLUMN "cv_shown" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "position_achievements" ADD COLUMN "cv_text" jsonb;--> statement-breakpoint
ALTER TABLE "positions" ADD COLUMN "cv_shown" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "positions" ADD COLUMN "cv_text" jsonb;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "cv_published" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "cv_reviews" ADD CONSTRAINT "cv_reviews_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- The old switch stays off for good: an earlier release reads it and would show a CV nobody approved.
UPDATE "profiles" SET "cv_public" = false WHERE "cv_public";
