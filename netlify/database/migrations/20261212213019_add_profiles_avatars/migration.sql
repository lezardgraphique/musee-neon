CREATE TABLE "profiles" (
	"user_id" text PRIMARY KEY,
	"avatar_key" text,
	"gen_day" text DEFAULT '' NOT NULL,
	"gen_count" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "visitors" ADD COLUMN "user_id" text;