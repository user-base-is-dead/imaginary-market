-- How people sign in has a database of its own now (drizzle-credentials). This runs on new, empty databases: with accounts
-- in it, it stops before anything is lost.
DO $$ BEGIN
	IF EXISTS (SELECT 1 FROM "users") THEN
		RAISE EXCEPTION 'This database still holds the logins. It was made by an older version of the site.';
	END IF;
END $$;--> statement-breakpoint
DROP TABLE "sign_in_places", "sessions", "email_codes";--> statement-breakpoint
ALTER TABLE "users" DROP COLUMN "email", DROP COLUMN "password_hash", DROP COLUMN "email_verified_at";
