ALTER TABLE "profiles" ADD COLUMN "look_seed" text;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "email" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "first_visit" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "profiles" ADD COLUMN "last_visit" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "visitors" ADD COLUMN "account_id" text;--> statement-breakpoint
ALTER TABLE "visitors" ADD COLUMN "city" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "visitors" ADD COLUMN "country" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "visitors" ADD COLUMN "device" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- Les comptes déjà venus gardent l'apparence de leur dernière visite
INSERT INTO "profiles" ("user_id", "look_seed", "first_visit", "last_visit")
SELECT "user_id", (array_agg("id" ORDER BY "last_seen" DESC))[1], min("first_seen"), max("last_seen")
FROM "visitors" WHERE "user_id" IS NOT NULL GROUP BY "user_id"
ON CONFLICT ("user_id") DO UPDATE SET
  "look_seed" = coalesce("profiles"."look_seed", excluded."look_seed"),
  "first_visit" = coalesce("profiles"."first_visit", excluded."first_visit"),
  "last_visit" = coalesce("profiles"."last_visit", excluded."last_visit");--> statement-breakpoint
UPDATE "visitors" SET "account_id" = "user_id" WHERE "user_id" IS NOT NULL;
