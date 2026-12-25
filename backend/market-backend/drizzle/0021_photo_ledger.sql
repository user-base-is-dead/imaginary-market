CREATE TABLE "photos" (
	"name" text PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"kind" text DEFAULT '' NOT NULL,
	"bytes" integer DEFAULT 0 NOT NULL,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"retry_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "photos" ADD CONSTRAINT "photos_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "photos_expiry_idx" ON "photos" USING btree ("expires_at") WHERE "photos"."expires_at" is not null;--> statement-breakpoint
CREATE INDEX "photos_time_idx" ON "photos" USING btree ("created_at");--> statement-breakpoint
ALTER TABLE "support_messages" ADD COLUMN "photo" text;--> statement-breakpoint
ALTER TABLE "support_messages" ADD COLUMN "photo_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "photo" text;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD COLUMN "photo_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "store_messages" ADD COLUMN "photo" text;--> statement-breakpoint
ALTER TABLE "store_messages" ADD COLUMN "photo_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "room_messages" ADD COLUMN "photo" text;--> statement-breakpoint
ALTER TABLE "room_messages" ADD COLUMN "photo_until" timestamp with time zone;
