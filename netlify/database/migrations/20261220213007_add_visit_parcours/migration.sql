ALTER TABLE "visit_log" ADD COLUMN "rooms" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "visit_log" ADD COLUMN "seen" text DEFAULT '' NOT NULL;