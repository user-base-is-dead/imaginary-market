CREATE TABLE "usdt_payments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"units" bigint NOT NULL,
	"rate" double precision NOT NULL,
	"address" text NOT NULL,
	"from_block" bigint NOT NULL,
	"state" text DEFAULT 'waiting' NOT NULL,
	"claim" text,
	"claimed_at" timestamp with time zone,
	"note" text DEFAULT '' NOT NULL,
	"tx_hash" text,
	"sender" text,
	"received" bigint,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"done_at" timestamp with time zone,
	CONSTRAINT "usdt_payments_order_id_unique" UNIQUE("order_id"),
	CONSTRAINT "usdt_payments_units_unique" UNIQUE("units"),
	CONSTRAINT "usdt_payments_tx_hash_unique" UNIQUE("tx_hash")
);
--> statement-breakpoint
CREATE TABLE "payout_wallets" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"address" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"payment_id" uuid NOT NULL,
	"item_id" uuid,
	"user_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"units" bigint NOT NULL,
	"inr" integer,
	"state" text DEFAULT 'due' NOT NULL,
	"to_address" text,
	"start_block" bigint,
	"started_at" timestamp with time zone,
	"tx_hash" text,
	"fee_wei" text,
	"sponsored" boolean DEFAULT false NOT NULL,
	"failed" boolean DEFAULT false NOT NULL,
	"sent_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"sent_at" timestamp with time zone,
	CONSTRAINT "payouts_item_id_unique" UNIQUE("item_id"),
	CONSTRAINT "payouts_tx_hash_unique" UNIQUE("tx_hash")
);
--> statement-breakpoint
ALTER TABLE "usdt_payments" ADD CONSTRAINT "usdt_payments_order_id_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payout_wallets" ADD CONSTRAINT "payout_wallets_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_payment_id_usdt_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."usdt_payments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_item_id_order_items_id_fk" FOREIGN KEY ("item_id") REFERENCES "public"."order_items"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_sent_by_users_id_fk" FOREIGN KEY ("sent_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "payouts_state_idx" ON "payouts" USING btree ("state","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "payouts_late_idx" ON "payouts" USING btree ("payment_id") WHERE "payouts"."item_id" is null;