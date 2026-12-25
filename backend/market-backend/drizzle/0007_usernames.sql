ALTER TABLE "users" ADD COLUMN "username" text;--> statement-breakpoint
-- Existing accounts get a handle made from their email name plus a bit of their id, so each is unique. They can change it from their profile.
UPDATE "users" SET "username" = left(coalesce(nullif(regexp_replace(lower(split_part("email", '@', 1)), '[^a-z0-9_]', '', 'g'), ''), 'user'), 13) || '_' || substr(replace("id"::text, '-', ''), 1, 6);--> statement-breakpoint
ALTER TABLE "users" ALTER COLUMN "username" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_username_unique" UNIQUE("username");
