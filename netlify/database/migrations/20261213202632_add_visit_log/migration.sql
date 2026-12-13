CREATE TABLE "visit_log" (
	"id" serial PRIMARY KEY,
	"session_id" text NOT NULL UNIQUE,
	"user_id" text,
	"name" text DEFAULT '' NOT NULL,
	"device" text DEFAULT '' NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "visit_log_started_idx" ON "visit_log" ("started_at");--> statement-breakpoint
CREATE INDEX "visit_log_user_idx" ON "visit_log" ("user_id");