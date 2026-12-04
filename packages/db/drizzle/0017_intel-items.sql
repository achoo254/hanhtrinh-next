CREATE TABLE "intel_items" (
	"id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid NOT NULL,
	"item_key" text NOT NULL,
	"category" text NOT NULL,
	"band" text NOT NULL,
	"trust" text NOT NULL,
	"score" smallint NOT NULL,
	"text" text NOT NULL,
	"cves" text[] DEFAULT '{}' NOT NULL,
	"entities" text[] DEFAULT '{}' NOT NULL,
	"link_hosts" text[] DEFAULT '{}' NOT NULL,
	"chat_count" smallint DEFAULT 1 NOT NULL,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"read_at" timestamp with time zone,
	"notified_at" timestamp with time zone,
	"created_at" timestamp with time zone NOT NULL,
	CONSTRAINT "intel_items_account_key_unique" UNIQUE("account_id","item_key"),
	CONSTRAINT "intel_items_category_check" CHECK ("intel_items"."category" in ('own', 'trend')),
	CONSTRAINT "intel_items_band_check" CHECK ("intel_items"."band" in ('hot', 'digest')),
	CONSTRAINT "intel_items_trust_check" CHECK ("intel_items"."trust" in ('unverified', 'sourced')),
	CONSTRAINT "intel_items_score_check" CHECK ("intel_items"."score" between 0 and 100),
	CONSTRAINT "intel_items_hot_sourced_check" CHECK ("intel_items"."band" <> 'hot' or "intel_items"."trust" = 'sourced')
);
--> statement-breakpoint
ALTER TABLE "intel_items" ADD CONSTRAINT "intel_items_account_id_accounts_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "intel_items_account_idx" ON "intel_items" USING btree ("account_id","last_seen_at");