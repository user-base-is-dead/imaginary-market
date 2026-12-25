CREATE TABLE "store_conversations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"store_id" uuid NOT NULL,
	"buyer_id" uuid NOT NULL,
	"owner_id" uuid NOT NULL,
	"buyer_unread" boolean DEFAULT false NOT NULL,
	"owner_unread" boolean DEFAULT false NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "store_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"conversation_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "stores" DROP CONSTRAINT "stores_owner_id_unique";--> statement-breakpoint
ALTER TABLE "support_threads" ALTER COLUMN "status" SET DEFAULT 'pending';--> statement-breakpoint
ALTER TABLE "chat_servers" ADD COLUMN "revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "allow_contact" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "application_messages" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "support_threads" ADD COLUMN "subject" text DEFAULT 'Support request' NOT NULL;--> statement-breakpoint
ALTER TABLE "support_threads" ADD COLUMN "contact_email" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "support_threads" ADD COLUMN "phone" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "support_threads" ADD COLUMN "previous_id" uuid;--> statement-breakpoint
ALTER TABLE "support_threads" ADD COLUMN "close_reason" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "store_conversations" ADD CONSTRAINT "store_conversations_store_id_stores_id_fk" FOREIGN KEY ("store_id") REFERENCES "public"."stores"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_conversations" ADD CONSTRAINT "store_conversations_buyer_id_users_id_fk" FOREIGN KEY ("buyer_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_conversations" ADD CONSTRAINT "store_conversations_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_messages" ADD CONSTRAINT "store_messages_conversation_id_store_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."store_conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "store_messages" ADD CONSTRAINT "store_messages_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "conversation_participants" ON "store_conversations" USING btree ("store_id","buyer_id","owner_id");--> statement-breakpoint
CREATE INDEX "conversation_owner" ON "store_conversations" USING btree ("owner_id","updated_at");--> statement-breakpoint
CREATE INDEX "conversation_buyer" ON "store_conversations" USING btree ("buyer_id","updated_at");--> statement-breakpoint
CREATE INDEX "conversation_history" ON "store_messages" USING btree ("conversation_id","id");--> statement-breakpoint
CREATE INDEX "stores_owner_idx" ON "stores" USING btree ("owner_id","status");--> statement-breakpoint
-- Keep the latest open conversation for each identity if concurrent legacy requests created duplicates.
WITH ranked AS (
  SELECT id, row_number() OVER (PARTITION BY user_id, guest_key ORDER BY last_at DESC, id DESC) AS n
  FROM support_threads WHERE status <> 'closed'
)
UPDATE support_threads SET status = 'closed', admin_unread = 0
WHERE id IN (SELECT id FROM ranked WHERE n > 1);
--> statement-breakpoint
CREATE UNIQUE INDEX "support_active_user_idx" ON "support_threads" USING btree ("user_id") WHERE "support_threads"."status" <> 'closed';--> statement-breakpoint
CREATE UNIQUE INDEX "support_active_guest_idx" ON "support_threads" USING btree ("guest_key") WHERE "support_threads"."status" <> 'closed';
