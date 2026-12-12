CREATE TABLE "visitors" (
	"id" text PRIMARY KEY,
	"x" real DEFAULT 0 NOT NULL,
	"z" real DEFAULT 0 NOT NULL,
	"yaw" real DEFAULT 0 NOT NULL,
	"art" integer DEFAULT -1 NOT NULL,
	"first_seen" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "visitors_last_seen_idx" ON "visitors" ("last_seen");--> statement-breakpoint
CREATE INDEX "visitors_first_seen_idx" ON "visitors" ("first_seen");