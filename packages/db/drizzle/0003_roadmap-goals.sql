CREATE TABLE "goal_carry_overs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"goal_id" uuid NOT NULL,
	"from_year" integer NOT NULL,
	"to_year" integer NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "goal_carry_overs_years_in_order" CHECK ("goal_carry_overs"."to_year" > "goal_carry_overs"."from_year")
);
--> statement-breakpoint
CREATE TABLE "goals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"horizon" smallint NOT NULL,
	"target_year" integer NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"description" text,
	"income_field" text,
	"income_threshold" text,
	"position_title" text,
	"skill_name" text,
	"skill_level" smallint,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "goals_account_id_id_unique" UNIQUE("account_id","id"),
	CONSTRAINT "goals_horizon_allowed" CHECK ("goals"."horizon" in (1, 3, 5)),
	CONSTRAINT "goals_kind_allowed" CHECK ("goals"."kind" in ('position', 'income', 'skill', 'other')),
	CONSTRAINT "goals_income_field_allowed" CHECK ("goals"."income_field" is null or "goals"."income_field" in ('net', 'gross')),
	CONSTRAINT "goals_skill_level_range" CHECK ("goals"."skill_level" is null or "goals"."skill_level" between 1 and 5),
	CONSTRAINT "goals_criteria_present" CHECK (("goals"."kind" <> 'income' or ("goals"."income_field" is not null and "goals"."income_threshold" is not null))
        and ("goals"."kind" <> 'position' or "goals"."position_title" is not null)
        and ("goals"."kind" <> 'skill' or ("goals"."skill_name" is not null and "goals"."skill_level" is not null)))
);
--> statement-breakpoint
CREATE TABLE "milestones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"account_id" uuid NOT NULL,
	"goal_id" uuid NOT NULL,
	"title" text NOT NULL,
	"due_on" date NOT NULL,
	"status" text NOT NULL,
	"note" text,
	"created_at" timestamp with time zone NOT NULL,
	"updated_at" timestamp with time zone NOT NULL,
	CONSTRAINT "milestones_status_allowed" CHECK ("milestones"."status" in ('todo', 'done', 'dropped'))
);
--> statement-breakpoint
ALTER TABLE "goal_carry_overs" ADD CONSTRAINT "goal_carry_overs_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goal_carry_overs" ADD CONSTRAINT "goal_carry_overs_goal_fk" FOREIGN KEY ("account_id","goal_id") REFERENCES "public"."goals"("account_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "goals" ADD CONSTRAINT "goals_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "milestones" ADD CONSTRAINT "milestones_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "milestones" ADD CONSTRAINT "milestones_goal_fk" FOREIGN KEY ("account_id","goal_id") REFERENCES "public"."goals"("account_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "goal_carry_overs_goal_idx" ON "goal_carry_overs" USING btree ("account_id","goal_id");--> statement-breakpoint
CREATE INDEX "goals_account_idx" ON "goals" USING btree ("account_id","target_year");--> statement-breakpoint
CREATE INDEX "milestones_account_due_idx" ON "milestones" USING btree ("account_id","due_on");--> statement-breakpoint
CREATE INDEX "milestones_goal_idx" ON "milestones" USING btree ("account_id","goal_id");