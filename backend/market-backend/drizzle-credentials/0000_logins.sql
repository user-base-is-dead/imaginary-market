CREATE TABLE "accounts" (
	"id" uuid PRIMARY KEY NOT NULL,
	"uid" bigint NOT NULL UNIQUE,
	"email" text NOT NULL UNIQUE,
	"password_hash" text NOT NULL,
	"email_verified_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "email_codes" (
	"user_id" uuid PRIMARY KEY NOT NULL REFERENCES "accounts"("id") ON DELETE CASCADE,
	"code_hash" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"sent_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE TABLE "sessions" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" uuid NOT NULL REFERENCES "accounts"("id") ON DELETE CASCADE,
	"kind" text DEFAULT 'shop' NOT NULL,
	"device" text DEFAULT '' NOT NULL,
	"device_id" bigint DEFAULT (floor(random() * 9007199254740990) + 1)::bigint NOT NULL UNIQUE,
	"push_token" text,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE INDEX "sessions_user_idx" ON "sessions" ("user_id");--> statement-breakpoint
CREATE TABLE "sign_in_places" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" uuid NOT NULL REFERENCES "accounts"("id") ON DELETE CASCADE,
	"session_id" text NOT NULL,
	"kind" text DEFAULT 'shop' NOT NULL,
	"spot" text NOT NULL,
	"device" text NOT NULL,
	"browser" text DEFAULT '' NOT NULL,
	"system" text DEFAULT '' NOT NULL,
	"type" text DEFAULT 'computer' NOT NULL,
	"ip" text DEFAULT '' NOT NULL,
	"country" text DEFAULT '' NOT NULL,
	"region" text DEFAULT '' NOT NULL,
	"city" text DEFAULT '' NOT NULL,
	"network" text DEFAULT '' NOT NULL,
	"local" boolean DEFAULT false NOT NULL,
	"vpn" text DEFAULT '' NOT NULL,
	"first_at" timestamp with time zone DEFAULT now() NOT NULL,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL
);--> statement-breakpoint
CREATE UNIQUE INDEX "sign_in_places_spot_uq" ON "sign_in_places" ("session_id", "spot");--> statement-breakpoint
CREATE INDEX "sign_in_places_user_idx" ON "sign_in_places" ("user_id", "seen_at");
