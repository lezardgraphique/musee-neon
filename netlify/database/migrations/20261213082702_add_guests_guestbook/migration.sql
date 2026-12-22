CREATE TABLE "guestbook" (
	"id" serial PRIMARY KEY,
	"user_id" text,
	"name" text DEFAULT '' NOT NULL,
	"body" text NOT NULL,
	"seen" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "guests" (
	"user_id" text PRIMARY KEY,
	"name" text DEFAULT '' NOT NULL,
	"email" text DEFAULT '' NOT NULL,
	"visits" integer DEFAULT 1 NOT NULL,
	"first_visit" timestamp with time zone DEFAULT now() NOT NULL,
	"last_visit" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "guestbook_created_at_idx" ON "guestbook" ("created_at");--> statement-breakpoint
CREATE INDEX "guests_last_visit_idx" ON "guests" ("last_visit");