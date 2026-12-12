CREATE TABLE "artworks" (
	"id" serial PRIMARY KEY,
	"title" text NOT NULL,
	"wing" text DEFAULT 'Photographie' NOT NULL,
	"technique" text DEFAULT '' NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"image_key" text NOT NULL,
	"aspect" real DEFAULT 1 NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "comments" (
	"id" serial PRIMARY KEY,
	"art_key" text NOT NULL,
	"art_title" text DEFAULT '' NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"rating" integer NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"approved" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "museum" (
	"id" integer PRIMARY KEY,
	"places" integer DEFAULT 5 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX "artworks_wing_position_idx" ON "artworks" ("wing","position");--> statement-breakpoint
CREATE INDEX "comments_art_key_idx" ON "comments" ("art_key","approved");--> statement-breakpoint
CREATE INDEX "comments_approved_idx" ON "comments" ("approved","created_at");