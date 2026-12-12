CREATE TABLE "favorites" (
	"user_id" text,
	"art_key" text,
	"art_title" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "favorites_pkey" PRIMARY KEY("user_id","art_key")
);
--> statement-breakpoint
ALTER TABLE "comments" ADD COLUMN "user_id" text;