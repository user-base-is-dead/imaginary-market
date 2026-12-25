DROP INDEX "support_active_user_idx";--> statement-breakpoint
DROP INDEX "support_active_guest_idx";--> statement-breakpoint
DROP INDEX "support_threads_user_idx";--> statement-breakpoint
DROP INDEX "support_threads_guest_idx";--> statement-breakpoint
ALTER TABLE "support_threads" ADD COLUMN "closed_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "support_threads_user_idx" ON "support_threads" USING btree ("user_id","last_at");--> statement-breakpoint
CREATE INDEX "support_threads_guest_idx" ON "support_threads" USING btree ("guest_key","last_at");--> statement-breakpoint
UPDATE "support_threads" SET "closed_at" = "last_at" WHERE "status" = 'closed' AND "closed_at" IS NULL;
