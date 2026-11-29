CREATE TABLE "art_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"position_id" uuid,
	"year" smallint,
	"status" text NOT NULL,
	"attempts" smallint DEFAULT 0 NOT NULL,
	"lease_until" timestamp with time zone,
	"prompt" text NOT NULL,
	"seed" integer NOT NULL,
	"error" text,
	"result_mime" text,
	"created_at" timestamp with time zone NOT NULL,
	"finished_at" timestamp with time zone,
	CONSTRAINT "art_jobs_kind_allowed" CHECK ("art_jobs"."kind" in ('image', 'clip')),
	CONSTRAINT "art_jobs_status_allowed" CHECK ("art_jobs"."status" in ('pending', 'working', 'done', 'failed')),
	CONSTRAINT "art_jobs_one_subject" CHECK (("art_jobs"."position_id" is null) <> ("art_jobs"."year" is null) and ("art_jobs"."kind" = 'image' or "art_jobs"."year" is not null))
);
--> statement-breakpoint
CREATE TABLE "art_profiles" (
	"account_id" uuid PRIMARY KEY NOT NULL,
	"portrait_mime" text,
	"portrait_uploaded_at" timestamp with time zone,
	"keep_portrait" boolean DEFAULT false NOT NULL,
	"reference_mime" text,
	"updated_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "art_jobs" ADD CONSTRAINT "art_jobs_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "art_jobs" ADD CONSTRAINT "art_jobs_position_fk" FOREIGN KEY ("account_id","position_id") REFERENCES "public"."positions"("account_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "art_profiles" ADD CONSTRAINT "art_profiles_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "art_jobs_account_idx" ON "art_jobs" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "art_jobs_queue_idx" ON "art_jobs" USING btree ("status","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "art_jobs_one_active_per_subject" ON "art_jobs" USING btree ("account_id","kind",coalesce("position_id"::text, "year"::text)) WHERE "art_jobs"."status" in ('pending', 'working');