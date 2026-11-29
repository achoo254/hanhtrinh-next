CREATE TABLE "assessments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"model" text NOT NULL,
	"role" text NOT NULL,
	"summary" text NOT NULL,
	"domains" jsonb NOT NULL,
	"points" jsonb NOT NULL,
	"trends" jsonb NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "assessments_account_id_id_unique" UNIQUE("account_id","id")
);
--> statement-breakpoint
CREATE TABLE "recommendations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"assessment_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"reason" text NOT NULL,
	"priority" smallint NOT NULL,
	"resources" jsonb NOT NULL,
	"goal_suggestion" jsonb,
	"status" text NOT NULL,
	"dismiss_reason" text,
	"goal_id" uuid,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "recommendations_kind_allowed" CHECK ("recommendations"."kind" in ('learn', 'change', 'try')),
	CONSTRAINT "recommendations_status_allowed" CHECK ("recommendations"."status" in ('new', 'accepted', 'dismissed', 'done')),
	CONSTRAINT "recommendations_priority_range" CHECK ("recommendations"."priority" between 1 and 3)
);
--> statement-breakpoint
ALTER TABLE "assessments" ADD CONSTRAINT "assessments_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_assessment_fk" FOREIGN KEY ("account_id","assessment_id") REFERENCES "public"."assessments"("account_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "assessments_account_idx" ON "assessments" USING btree ("account_id","created_at");--> statement-breakpoint
CREATE INDEX "recommendations_account_idx" ON "recommendations" USING btree ("account_id","status");