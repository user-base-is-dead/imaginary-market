CREATE TABLE "wallet_sends" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payout_id" uuid,
	"from_address" text NOT NULL,
	"to_address" text NOT NULL,
	"units" bigint NOT NULL,
	"nonce" integer NOT NULL,
	"raw" text NOT NULL,
	"hash" text NOT NULL,
	"state" text DEFAULT 'pending' NOT NULL,
	"sent_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "wallet_sends_hash_unique" UNIQUE("hash")
);
--> statement-breakpoint
ALTER TABLE "wallet_sends" ADD CONSTRAINT "wallet_sends_payout_id_payouts_id_fk" FOREIGN KEY ("payout_id") REFERENCES "public"."payouts"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "wallet_sends" ADD CONSTRAINT "wallet_sends_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_sends_nonce" ON "wallet_sends" USING btree ("from_address","nonce") WHERE "wallet_sends"."state" <> 'dead';
--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "from_address" text;
--> statement-breakpoint
CREATE TABLE "rooms" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"name" text DEFAULT '' NOT NULL,
	"owner_id" uuid,
	"item_id" uuid,
	"pair" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rooms_item_id_unique" UNIQUE("item_id"),
	CONSTRAINT "rooms_pair_unique" UNIQUE("pair")
);
--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_owner_id_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "rooms" ADD CONSTRAINT "rooms_item_id_order_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."order_items"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE TABLE "room_members" (
	"room_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"last_read" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "room_members_room_id_user_id_pk" PRIMARY KEY("room_id","user_id")
);
--> statement-breakpoint
ALTER TABLE "room_members" ADD CONSTRAINT "room_members_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "room_members" ADD CONSTRAINT "room_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "room_members_user" ON "room_members" USING btree ("user_id");
--> statement-breakpoint
CREATE TABLE "room_messages" (
	"id" serial PRIMARY KEY NOT NULL,
	"room_id" uuid NOT NULL,
	"author_id" uuid NOT NULL,
	"role" text DEFAULT 'member' NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "room_messages" ADD CONSTRAINT "room_messages_room_id_rooms_id_fk" FOREIGN KEY ("room_id") REFERENCES "public"."rooms"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "room_messages" ADD CONSTRAINT "room_messages_author_id_users_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "room_messages_room" ON "room_messages" USING btree ("room_id","id");
--> statement-breakpoint
-- Every order discussion becomes an order group. The old table stays as it was, unused.
INSERT INTO "rooms" ("kind", "item_id", "created_at", "updated_at")
SELECT 'order', "item_id", min("created_at"), max("created_at") FROM "order_discussions" GROUP BY "item_id";
--> statement-breakpoint
INSERT INTO "room_messages" ("room_id", "author_id", "role", "body", "created_at")
SELECT r."id", d."author", lower(d."role"), d."body", d."created_at"
FROM "order_discussions" d JOIN "rooms" r ON r."item_id" = d."item_id" ORDER BY d."created_at", d."id";
--> statement-breakpoint
INSERT INTO "room_members" ("room_id", "user_id", "role", "last_read")
SELECT r."id", o."buyer_id", 'buyer', (SELECT coalesce(max(m."id"), 0) FROM "room_messages" m WHERE m."room_id" = r."id")
FROM "rooms" r JOIN "order_items" i ON i."id" = r."item_id" JOIN "orders" o ON o."id" = i."order_id";
--> statement-breakpoint
INSERT INTO "room_members" ("room_id", "user_id", "role", "last_read")
SELECT r."id", s."owner_id", 'seller', (SELECT coalesce(max(m."id"), 0) FROM "room_messages" m WHERE m."room_id" = r."id")
FROM "rooms" r JOIN "order_items" i ON i."id" = r."item_id" JOIN "stores" s ON s."id" = i."store_id"
ON CONFLICT DO NOTHING;
--> statement-breakpoint
INSERT INTO "room_members" ("room_id", "user_id", "role", "last_read")
SELECT r."id", u."id", 'admin', (SELECT coalesce(max(m."id"), 0) FROM "room_messages" m WHERE m."room_id" = r."id")
FROM "rooms" r CROSS JOIN "users" u WHERE u."role" = 'admin'
ON CONFLICT DO NOTHING;
--> statement-breakpoint
-- Unread becomes an exact number: the last message each side has read, instead of yes or no.
ALTER TABLE "store_conversations" ADD COLUMN "buyer_read" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "store_conversations" ADD COLUMN "owner_read" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE "store_conversations" c SET
	"buyer_read" = (SELECT coalesce(max(m."id"), 0) FROM "store_messages" m WHERE m."conversation_id" = c."id" AND (NOT c."buyer_unread" OR m."author_id" = c."buyer_id")),
	"owner_read" = (SELECT coalesce(max(m."id"), 0) FROM "store_messages" m WHERE m."conversation_id" = c."id" AND (NOT c."owner_unread" OR m."author_id" = c."owner_id"));
--> statement-breakpoint
ALTER TABLE "store_conversations" DROP COLUMN "buyer_unread";
--> statement-breakpoint
ALTER TABLE "store_conversations" DROP COLUMN "owner_unread";
--> statement-breakpoint
ALTER TABLE "chat_members" ADD COLUMN "last_read" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
UPDATE "chat_members" c SET "last_read" = (SELECT coalesce(max(m."id"), 0) FROM "chat_messages" m WHERE m."server_id" = c."server_id");
