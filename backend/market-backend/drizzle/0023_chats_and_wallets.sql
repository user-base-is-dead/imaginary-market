-- Chats, groups, channels and wallets (written in C++) live in the same database as the shop, on the same accounts:
-- "chat" and "wallet" hold their own tables, and people are always "users" of the shop. There a person is a number ("uid").
CREATE SCHEMA "chat";--> statement-breakpoint
CREATE SCHEMA "wallet";--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "uid" bigint DEFAULT (floor(random() * 9007199254740990) + 1)::bigint NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD CONSTRAINT "users_uid_unique" UNIQUE("uid");--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "bio" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "show_last_seen" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "last_seen_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "users_username_lower" ON "users" (lower("username"));--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "device_id" bigint DEFAULT (floor(random() * 9007199254740990) + 1)::bigint NOT NULL;--> statement-breakpoint
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_device_id_unique" UNIQUE("device_id");--> statement-breakpoint
ALTER TABLE "sessions" ADD COLUMN "push_token" text;--> statement-breakpoint
CREATE TABLE "app_platforms" (
	"platform" text PRIMARY KEY NOT NULL CHECK ("platform" IN ('android', 'web')),
	"min_version" integer DEFAULT 0 NOT NULL,
	"blocked_versions" integer[] DEFAULT '{}' NOT NULL,
	"flags" jsonb DEFAULT '{}' NOT NULL
);--> statement-breakpoint
CREATE TABLE "app_releases" (
	"id" bigserial PRIMARY KEY NOT NULL,
	"platform" text NOT NULL REFERENCES "app_platforms"("platform"),
	"version_code" integer NOT NULL,
	"version_name" text NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"download_url" text DEFAULT '' NOT NULL,
	"play_url" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	UNIQUE("platform", "version_code")
);--> statement-breakpoint
INSERT INTO "app_platforms" ("platform") VALUES ('android'), ('web');--> statement-breakpoint
CREATE VIEW "chat"."users" AS
	SELECT "uid" AS "id", "username", CASE WHEN "deleted_at" IS NULL THEN "username" ELSE '' END AS "display_name", "bio", COALESCE("avatar", '') AS "photo",
		"role" = 'admin' AS "staff", "muted", "show_last_seen", "last_seen_at", "created_at", "suspended_at" AS "disabled_at", "deleted_at"
	FROM "public"."users";--> statement-breakpoint
CREATE TABLE "chat"."chats" (
	"id" bigint PRIMARY KEY NOT NULL,
	"type" text NOT NULL CHECK ("type" IN ('dm', 'group', 'channel', 'text')),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"pinned_message_id" bigint
);--> statement-breakpoint
CREATE TABLE "chat"."chat_members" (
	"chat_id" bigint NOT NULL REFERENCES "chat"."chats"("id") ON DELETE CASCADE,
	"user_id" bigint NOT NULL REFERENCES "public"."users"("uid") ON DELETE CASCADE,
	"status" text DEFAULT 'active' NOT NULL CHECK ("status" IN ('active', 'request', 'restricted')),
	"last_read_message_id" bigint DEFAULT 0 NOT NULL,
	"muted" boolean DEFAULT false NOT NULL,
	"pinned_at" timestamp with time zone,
	"role" text DEFAULT 'member' NOT NULL CHECK ("role" IN ('owner', 'admin', 'member')),
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	PRIMARY KEY("chat_id", "user_id")
);--> statement-breakpoint
CREATE INDEX "chat_members_user_id_idx" ON "chat"."chat_members" ("user_id");--> statement-breakpoint
CREATE TABLE "chat"."dm_pairs" (
	"user_low" bigint NOT NULL REFERENCES "public"."users"("uid") ON DELETE CASCADE,
	"user_high" bigint NOT NULL REFERENCES "public"."users"("uid") ON DELETE CASCADE,
	"chat_id" bigint NOT NULL UNIQUE REFERENCES "chat"."chats"("id") ON DELETE CASCADE,
	PRIMARY KEY("user_low", "user_high"),
	CHECK ("user_low" < "user_high")
);--> statement-breakpoint
CREATE TABLE "chat"."messages" (
	"chat_id" bigint NOT NULL REFERENCES "chat"."chats"("id") ON DELETE CASCADE,
	"id" bigint NOT NULL,
	"sender_id" bigint NOT NULL,
	"sender_device_id" bigint NOT NULL,
	"ciphertext" bytea,
	"edited_at" timestamp with time zone,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"allow_reactions" boolean DEFAULT true NOT NULL,
	"allow_comments" boolean DEFAULT true NOT NULL,
	"view_count" integer DEFAULT 0 NOT NULL,
	"comment_count" integer DEFAULT 0 NOT NULL,
	"reply_to_id" bigint,
	"forwarded_from_id" bigint,
	"forwarded_from_chat_id" bigint,
	PRIMARY KEY("chat_id", "id")
) PARTITION BY HASH ("chat_id");--> statement-breakpoint
DO $$ BEGIN
	FOR part IN 0..15 LOOP
		EXECUTE format('CREATE TABLE chat.messages_p%s PARTITION OF chat.messages FOR VALUES WITH (MODULUS 16, REMAINDER %s)', part, part);
	END LOOP;
END $$;--> statement-breakpoint
CREATE TABLE "chat"."media" (
	"id" bigint PRIMARY KEY NOT NULL,
	"owner_id" bigint NOT NULL REFERENCES "public"."users"("uid") ON DELETE CASCADE,
	"storage_key" text NOT NULL,
	"size" bigint NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
-- A room is a group or a channel. The chat of a bought item is a group too: "order_item_id" says which one.
CREATE TABLE "chat"."rooms" (
	"chat_id" bigint PRIMARY KEY NOT NULL REFERENCES "chat"."chats"("id") ON DELETE CASCADE,
	"title" text NOT NULL,
	"about" text DEFAULT '' NOT NULL,
	"username" text,
	"is_public" boolean NOT NULL,
	"photo_id" bigint REFERENCES "chat"."media"("id") ON DELETE SET NULL,
	"invite_code" text NOT NULL UNIQUE,
	"members_can_send" boolean DEFAULT true NOT NULL,
	"members_can_add" boolean DEFAULT false NOT NULL,
	"order_item_id" uuid UNIQUE REFERENCES "public"."order_items"("id") ON DELETE SET NULL,
	"closed_at" timestamp with time zone,
	CHECK ("is_public" = ("username" IS NOT NULL))
);--> statement-breakpoint
CREATE UNIQUE INDEX "rooms_username_idx" ON "chat"."rooms" (lower("username"));--> statement-breakpoint
CREATE TABLE "chat"."room_bans" (
	"chat_id" bigint NOT NULL REFERENCES "chat"."chats"("id") ON DELETE CASCADE,
	"user_id" bigint NOT NULL REFERENCES "public"."users"("uid") ON DELETE CASCADE,
	PRIMARY KEY("chat_id", "user_id")
);--> statement-breakpoint
CREATE TABLE "chat"."room_categories" (
	"id" bigint PRIMARY KEY NOT NULL,
	"room_id" bigint NOT NULL REFERENCES "chat"."chats"("id") ON DELETE CASCADE,
	"name" text NOT NULL CHECK (char_length("name") BETWEEN 1 AND 32),
	"position" integer NOT NULL
);--> statement-breakpoint
CREATE INDEX "room_categories_room_idx" ON "chat"."room_categories" ("room_id", "position");--> statement-breakpoint
CREATE TABLE "chat"."room_channels" (
	"chat_id" bigint PRIMARY KEY NOT NULL REFERENCES "chat"."chats"("id") ON DELETE CASCADE,
	"room_id" bigint NOT NULL REFERENCES "chat"."chats"("id") ON DELETE CASCADE,
	"category_id" bigint REFERENCES "chat"."room_categories"("id") ON DELETE SET NULL,
	"name" text NOT NULL CHECK (char_length("name") BETWEEN 1 AND 32),
	"position" integer NOT NULL,
	"synced" boolean DEFAULT true NOT NULL
);--> statement-breakpoint
CREATE INDEX "room_channels_room_idx" ON "chat"."room_channels" ("room_id", "position");--> statement-breakpoint
CREATE TABLE "chat"."channel_reads" (
	"chat_id" bigint NOT NULL REFERENCES "chat"."chats"("id") ON DELETE CASCADE,
	"user_id" bigint NOT NULL REFERENCES "public"."users"("uid") ON DELETE CASCADE,
	"last_read_message_id" bigint DEFAULT 0 NOT NULL,
	PRIMARY KEY("chat_id", "user_id")
);--> statement-breakpoint
CREATE TABLE "chat"."room_roles" (
	"id" bigint PRIMARY KEY NOT NULL,
	"room_id" bigint NOT NULL REFERENCES "chat"."chats"("id") ON DELETE CASCADE,
	"name" text NOT NULL CHECK (char_length("name") BETWEEN 1 AND 32),
	"color" text,
	"separate" boolean DEFAULT false NOT NULL,
	"permissions" text[] DEFAULT '{}' NOT NULL,
	"position" integer NOT NULL,
	"builtin" boolean DEFAULT false NOT NULL
);--> statement-breakpoint
CREATE INDEX "room_roles_room_idx" ON "chat"."room_roles" ("room_id", "position");--> statement-breakpoint
CREATE TABLE "chat"."member_roles" (
	"room_id" bigint NOT NULL REFERENCES "chat"."chats"("id") ON DELETE CASCADE,
	"user_id" bigint NOT NULL REFERENCES "public"."users"("uid") ON DELETE CASCADE,
	"role_id" bigint NOT NULL REFERENCES "chat"."room_roles"("id") ON DELETE CASCADE,
	PRIMARY KEY("role_id", "user_id")
);--> statement-breakpoint
CREATE INDEX "member_roles_member_idx" ON "chat"."member_roles" ("room_id", "user_id");--> statement-breakpoint
CREATE TABLE "chat"."channel_overrides" (
	"scope_id" bigint NOT NULL,
	"room_id" bigint NOT NULL REFERENCES "chat"."chats"("id") ON DELETE CASCADE,
	"target_type" text NOT NULL CHECK ("target_type" IN ('everyone', 'role', 'member')),
	"target_id" bigint NOT NULL,
	"allow" text[] DEFAULT '{}' NOT NULL,
	"deny" text[] DEFAULT '{}' NOT NULL,
	PRIMARY KEY("scope_id", "target_type", "target_id")
);--> statement-breakpoint
CREATE INDEX "channel_overrides_room_idx" ON "chat"."channel_overrides" ("room_id");--> statement-breakpoint
CREATE TABLE "chat"."post_views" (
	"chat_id" bigint NOT NULL,
	"message_id" bigint NOT NULL,
	"user_id" bigint NOT NULL REFERENCES "public"."users"("uid") ON DELETE CASCADE,
	PRIMARY KEY("chat_id", "message_id", "user_id"),
	FOREIGN KEY("chat_id", "message_id") REFERENCES "chat"."messages"("chat_id", "id") ON DELETE CASCADE
);--> statement-breakpoint
CREATE TABLE "chat"."post_reactions" (
	"chat_id" bigint NOT NULL,
	"message_id" bigint NOT NULL,
	"user_id" bigint NOT NULL REFERENCES "public"."users"("uid") ON DELETE CASCADE,
	"emoji" text NOT NULL CHECK ("emoji" IN ('👍', '❤️', '🔥', '😂', '😮', '😢')),
	PRIMARY KEY("chat_id", "message_id", "user_id"),
	FOREIGN KEY("chat_id", "message_id") REFERENCES "chat"."messages"("chat_id", "id") ON DELETE CASCADE
);--> statement-breakpoint
CREATE TABLE "chat"."post_comments" (
	"id" bigint PRIMARY KEY NOT NULL,
	"chat_id" bigint NOT NULL,
	"message_id" bigint NOT NULL,
	"user_id" bigint NOT NULL REFERENCES "public"."users"("uid") ON DELETE CASCADE,
	"body" text NOT NULL CHECK (char_length("body") BETWEEN 1 AND 2000),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	FOREIGN KEY("chat_id", "message_id") REFERENCES "chat"."messages"("chat_id", "id") ON DELETE CASCADE
);--> statement-breakpoint
CREATE INDEX "post_comments_post_idx" ON "chat"."post_comments" ("chat_id", "message_id", "id");--> statement-breakpoint
CREATE FUNCTION "chat"."apply_override"(perms text[], deny text[], allow text[]) RETURNS text[] LANGUAGE sql IMMUTABLE AS $$
	SELECT COALESCE(array_agg(DISTINCT key), '{}') FROM (
		SELECT unnest(perms) AS key EXCEPT SELECT unnest(COALESCE(deny, '{}'))
		UNION SELECT unnest(COALESCE(allow, '{}'))
	) keys
$$;--> statement-breakpoint
CREATE FUNCTION "chat"."scope_permissions"(p_room bigint, p_scope bigint, p_user bigint) RETURNS text[] LANGUAGE plpgsql STABLE AS $$
DECLARE
	all_keys CONSTANT text[] := ARRAY['viewChannel', 'sendMessages', 'deleteMessages', 'manageChannel', 'managePermissions'];
	v_role text;
	v_status text;
	v_can_send boolean;
	v_closed boolean;
	v_group text[];
	v_perms text[];
	v_allow text[];
	v_deny text[];
BEGIN
	SELECT m.role, m.status INTO v_role, v_status FROM chat.chat_members m WHERE m.chat_id = p_room AND m.user_id = p_user;
	IF v_status IS DISTINCT FROM 'active' THEN
		RETURN '{}';
	END IF;
	SELECT r.members_can_send, r.closed_at IS NOT NULL INTO v_can_send, v_closed FROM chat.rooms r WHERE r.chat_id = p_room;
	IF v_role = 'owner' THEN
		RETURN CASE WHEN v_closed THEN array_remove(all_keys, 'sendMessages') ELSE all_keys END;
	END IF;

	SELECT COALESCE(array_agg(DISTINCT p), '{}') INTO v_group
	FROM chat.member_roles mr JOIN chat.room_roles rr ON rr.id = mr.role_id CROSS JOIN LATERAL unnest(rr.permissions) AS p
	WHERE mr.room_id = p_room AND mr.user_id = p_user;
	IF 'administrator' = ANY (v_group) THEN
		RETURN CASE WHEN v_closed THEN array_remove(all_keys, 'sendMessages') ELSE all_keys END;
	END IF;

	v_perms := ARRAY['viewChannel'];
	IF v_can_send OR 'sendAlways' = ANY (v_group) THEN
		v_perms := v_perms || 'sendMessages'::text;
	END IF;
	IF 'deleteMessages' = ANY (v_group) THEN
		v_perms := v_perms || 'deleteMessages'::text;
	END IF;
	IF 'manageChannels' = ANY (v_group) THEN
		v_perms := v_perms || 'manageChannel'::text;
	END IF;
	IF 'manageRoles' = ANY (v_group) THEN
		v_perms := v_perms || 'managePermissions'::text;
	END IF;

	SELECT o.deny, o.allow INTO v_deny, v_allow FROM chat.channel_overrides o
	WHERE o.scope_id = p_scope AND o.target_type = 'everyone';
	v_perms := chat.apply_override(v_perms, v_deny, v_allow);

	SELECT COALESCE(array_agg(DISTINCT d), '{}') INTO v_deny
	FROM chat.channel_overrides o JOIN chat.member_roles mr ON mr.role_id = o.target_id AND mr.user_id = p_user
	CROSS JOIN LATERAL unnest(o.deny) AS d
	WHERE o.scope_id = p_scope AND o.target_type = 'role';
	SELECT COALESCE(array_agg(DISTINCT a), '{}') INTO v_allow
	FROM chat.channel_overrides o JOIN chat.member_roles mr ON mr.role_id = o.target_id AND mr.user_id = p_user
	CROSS JOIN LATERAL unnest(o.allow) AS a
	WHERE o.scope_id = p_scope AND o.target_type = 'role';
	v_perms := chat.apply_override(v_perms, v_deny, v_allow);

	v_deny := NULL;
	v_allow := NULL;
	SELECT o.deny, o.allow INTO v_deny, v_allow FROM chat.channel_overrides o
	WHERE o.scope_id = p_scope AND o.target_type = 'member' AND o.target_id = p_user;
	v_perms := chat.apply_override(v_perms, v_deny, v_allow);

	IF NOT ('viewChannel' = ANY (v_perms)) THEN
		RETURN '{}';
	END IF;
	IF v_closed THEN
		v_perms := array_remove(v_perms, 'sendMessages');
	END IF;
	RETURN v_perms;
END
$$;--> statement-breakpoint
CREATE FUNCTION "chat"."channel_scope"(p_channel bigint) RETURNS bigint LANGUAGE sql STABLE AS $$
	SELECT CASE WHEN rc.synced AND rc.category_id IS NOT NULL THEN rc.category_id ELSE rc.chat_id END
	FROM chat.room_channels rc WHERE rc.chat_id = p_channel
$$;--> statement-breakpoint
CREATE FUNCTION "chat"."channel_permissions"(p_channel bigint, p_user bigint) RETURNS text[] LANGUAGE sql STABLE AS $$
	SELECT CASE WHEN rc.chat_id IS NULL THEN NULL
		ELSE chat.scope_permissions(rc.room_id, chat.channel_scope(rc.chat_id), p_user) END
	FROM chat.room_channels rc WHERE rc.chat_id = p_channel
$$;--> statement-breakpoint
CREATE FUNCTION "chat"."can_view_channel"(p_channel bigint, p_user bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
	SELECT COALESCE('viewChannel' = ANY (chat.channel_permissions(p_channel, p_user)), TRUE)
$$;--> statement-breakpoint
-- Wallets. The site only ever holds locked copies: nothing here opens without the owner's wallet password, so nothing here is ever deleted.
CREATE TABLE "wallet"."wallets" (
	"id" bigint PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL REFERENCES "public"."users"("uid"),
	"name" text NOT NULL CHECK (char_length("name") BETWEEN 1 AND 40),
	"note" text DEFAULT '' NOT NULL CHECK (char_length("note") <= 200),
	"address" text NOT NULL CHECK ("address" ~ '^0x[0-9a-fA-F]{40}$'),
	"locked_phrase" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	"keyring" jsonb
);--> statement-breakpoint
CREATE UNIQUE INDEX "wallets_user_address" ON "wallet"."wallets" ("user_id", lower("address"));--> statement-breakpoint
CREATE TABLE "wallet"."wallet_keyrings" (
	"user_id" bigint PRIMARY KEY NOT NULL REFERENCES "public"."users"("uid"),
	"kdf" jsonb NOT NULL,
	"locked_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "wallet"."wallet_access" (
	"user_id" bigint PRIMARY KEY NOT NULL REFERENCES "public"."users"("uid"),
	"salt" text NOT NULL CHECK ("salt" ~ '^[0-9a-f]{32}$'),
	"public_key" text NOT NULL CHECK ("public_key" ~ '^[0-9a-f]{64}$')
);--> statement-breakpoint
CREATE TABLE "wallet"."wallet_addresses" (
	"wallet_id" bigint NOT NULL REFERENCES "wallet"."wallets"("id"),
	"chain_id" integer NOT NULL,
	"address" text NOT NULL CHECK ("address" ~ '^[0-9A-Za-z:_-]{20,100}$'),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	PRIMARY KEY("wallet_id", "chain_id")
);--> statement-breakpoint
CREATE TABLE "wallet"."wallet_orders" (
	"user_id" bigint PRIMARY KEY NOT NULL REFERENCES "public"."users"("uid"),
	"ids" jsonb NOT NULL,
	"revision" bigint DEFAULT 1 NOT NULL
);--> statement-breakpoint
CREATE TABLE "wallet"."wallet_contacts" (
	"id" bigint PRIMARY KEY NOT NULL,
	"user_id" bigint NOT NULL REFERENCES "public"."users"("uid"),
	"name" text NOT NULL CHECK (char_length("name") BETWEEN 1 AND 40),
	"kind" text NOT NULL,
	"chain_id" integer NOT NULL,
	"address" text NOT NULL CHECK (char_length("address") BETWEEN 2 AND 100),
	"memo" text DEFAULT '' NOT NULL CHECK (char_length("memo") <= 100),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX "wallet_contacts_user" ON "wallet"."wallet_contacts" ("user_id");--> statement-breakpoint
CREATE TABLE "wallet"."wallet_marks" (
	"wallet_id" bigint NOT NULL REFERENCES "wallet"."wallets"("id"),
	"asset" text NOT NULL CHECK (char_length("asset") BETWEEN 1 AND 120),
	"mark" text NOT NULL CHECK ("mark" IN ('favourite', 'hidden')),
	PRIMARY KEY("wallet_id", "asset")
);--> statement-breakpoint
CREATE TABLE "wallet"."wallet_tokens" (
	"wallet_id" bigint NOT NULL REFERENCES "wallet"."wallets"("id"),
	"chain_id" integer NOT NULL,
	"contract" text NOT NULL CHECK ("contract" ~ '^[0-9A-Za-z:_-]{20,100}$'),
	"found_at" timestamp with time zone DEFAULT now() NOT NULL,
	PRIMARY KEY("wallet_id", "chain_id", "contract")
);--> statement-breakpoint
CREATE TABLE "wallet"."wallet_transfers" (
	"id" bigint PRIMARY KEY NOT NULL,
	"wallet_id" bigint NOT NULL REFERENCES "wallet"."wallets"("id"),
	"chain_id" integer NOT NULL,
	"hash" text NOT NULL CHECK ("hash" ~ '^[0-9A-Za-z+/=_-]{40,100}$'),
	"asset" text NOT NULL,
	"recipient" text NOT NULL,
	"amount" text NOT NULL,
	"nonce" bigint NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL CHECK ("status" IN ('pending', 'done', 'failed')),
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"op_hash" text DEFAULT '' NOT NULL CHECK ("op_hash" = '' OR "op_hash" ~ '^0x[0-9a-f]{64}$'),
	"network_fee" text DEFAULT '0' NOT NULL,
	"service_fee" text DEFAULT '0' NOT NULL,
	"fee_asset" text DEFAULT 'USDT' NOT NULL,
	"memo" text DEFAULT '' NOT NULL CHECK (char_length("memo") <= 200),
	"type" text DEFAULT 'transfer' NOT NULL CHECK ("type" IN ('transfer', 'approve', 'swap', 'bridge')),
	"to_asset" text DEFAULT '' NOT NULL,
	"to_amount" text DEFAULT '0' NOT NULL,
	"to_chain_id" integer DEFAULT 0 NOT NULL,
	"to_status" text DEFAULT '' NOT NULL CHECK ("to_status" IN ('', 'pending', 'done', 'returning', 'returned')),
	"to_hash" text DEFAULT '' NOT NULL CHECK (char_length("to_hash") <= 100),
	"fee_exact" boolean DEFAULT false NOT NULL,
	"route" text DEFAULT '' NOT NULL CHECK ("route" IN ('', 'across', 'lifi', 'thor')),
	UNIQUE("wallet_id", "hash")
);--> statement-breakpoint
CREATE INDEX "wallet_transfers_list" ON "wallet"."wallet_transfers" ("wallet_id", "id" DESC);--> statement-breakpoint
CREATE TABLE "wallet"."wallet_movements" (
	"id" bigint PRIMARY KEY NOT NULL,
	"wallet_id" bigint NOT NULL REFERENCES "wallet"."wallets"("id"),
	"chain_id" integer NOT NULL,
	"direction" text NOT NULL CHECK ("direction" IN ('in', 'out')),
	"hash" text NOT NULL CHECK ("hash" ~ '^[0-9A-Za-z+/=_-]{40,100}$'),
	"log_index" bigint NOT NULL,
	"asset" text NOT NULL,
	"peer" text NOT NULL,
	"amount" text NOT NULL,
	"created_at" timestamp with time zone NOT NULL,
	UNIQUE("wallet_id", "hash", "log_index", "direction")
);--> statement-breakpoint
CREATE INDEX "wallet_movements_list" ON "wallet"."wallet_movements" ("wallet_id", "chain_id", "created_at" DESC);--> statement-breakpoint
CREATE TABLE "wallet"."wallet_scans" (
	"chain_id" integer PRIMARY KEY NOT NULL,
	"block" bigint NOT NULL
);--> statement-breakpoint
CREATE TABLE "wallet"."wallet_history_sync" (
	"wallet_id" bigint NOT NULL REFERENCES "wallet"."wallets"("id"),
	"chain_id" integer NOT NULL,
	"stream" text NOT NULL,
	"cursor" text NOT NULL,
	PRIMARY KEY("wallet_id", "chain_id", "stream")
);--> statement-breakpoint
CREATE FUNCTION "wallet"."keep_wallet_data"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'wallet data is permanent';
END
$$;--> statement-breakpoint
CREATE TRIGGER "wallets_no_delete" BEFORE DELETE ON "wallet"."wallets" FOR EACH ROW EXECUTE FUNCTION "wallet"."keep_wallet_data"();--> statement-breakpoint
CREATE TRIGGER "wallets_no_key_change" BEFORE UPDATE OF "user_id", "address" ON "wallet"."wallets" FOR EACH ROW EXECUTE FUNCTION "wallet"."keep_wallet_data"();--> statement-breakpoint
CREATE TRIGGER "wallet_keyrings_no_delete" BEFORE DELETE ON "wallet"."wallet_keyrings" FOR EACH ROW EXECUTE FUNCTION "wallet"."keep_wallet_data"();--> statement-breakpoint
CREATE TRIGGER "wallet_addresses_permanent" BEFORE DELETE OR UPDATE ON "wallet"."wallet_addresses" FOR EACH ROW EXECUTE FUNCTION "wallet"."keep_wallet_data"();
