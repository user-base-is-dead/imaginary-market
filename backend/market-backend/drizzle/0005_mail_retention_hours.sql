ALTER TABLE "mail_policy" ALTER COLUMN "days" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "mail_policy" ADD COLUMN "hours" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Carry over a retention chosen in days.
UPDATE "mail_policy" SET "hours" = "days" * 24;