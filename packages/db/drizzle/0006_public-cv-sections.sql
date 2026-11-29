ALTER TABLE "profiles" ADD COLUMN "show_bio" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "show_achievements" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "show_art" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "cv_theme" text DEFAULT 'paper' NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "cv_indexable" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD CONSTRAINT "profiles_cv_theme_allowed" CHECK ("profiles"."cv_theme" in ('paper', 'ink'));