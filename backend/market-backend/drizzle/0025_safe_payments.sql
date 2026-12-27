ALTER TABLE "orders" ADD COLUMN "request_key" uuid;--> statement-breakpoint
ALTER TABLE "orders" ADD COLUMN "expired" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "orders_request_idx" ON "orders" USING btree ("buyer_id","request_key");--> statement-breakpoint
CREATE TABLE "usdt_received" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"tx_hash" text NOT NULL,
	"log_index" integer NOT NULL,
	"sender" text NOT NULL,
	"address" text NOT NULL,
	"units" bigint NOT NULL,
	"state" text NOT NULL,
	"payment_id" uuid,
	"seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usdt_received_transfer" UNIQUE("tx_hash","log_index")
);
--> statement-breakpoint
ALTER TABLE "usdt_received" ADD CONSTRAINT "usdt_received_payment_id_usdt_payments_id_fk" FOREIGN KEY ("payment_id") REFERENCES "public"."usdt_payments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "usdt_received_state_idx" ON "usdt_received" USING btree ("state");--> statement-breakpoint
-- Money that was counted before this list existed. Its place in the transaction wasn't kept: -1 stands for all of it.
INSERT INTO "usdt_received" ("tx_hash", "log_index", "sender", "address", "units", "state", "payment_id", "seen_at")
SELECT "tx_hash", -1, coalesce("sender", ''), "address", coalesce("received", 0), 'counted', "id", coalesce("done_at", "created_at") FROM "usdt_payments" WHERE "tx_hash" IS NOT NULL;--> statement-breakpoint
-- One transaction may pay two orders, so its hash can stand with both. usdt_received keeps each transfer from counting twice.
ALTER TABLE "usdt_payments" DROP CONSTRAINT "usdt_payments_tx_hash_unique";--> statement-breakpoint
CREATE INDEX "usdt_payments_tx_idx" ON "usdt_payments" USING btree ("tx_hash");--> statement-breakpoint
ALTER TABLE "payouts" ADD COLUMN "received_id" uuid;--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_received_id_unique" UNIQUE("received_id");--> statement-breakpoint
ALTER TABLE "payouts" ADD CONSTRAINT "payouts_received_id_usdt_received_id_fk" FOREIGN KEY ("received_id") REFERENCES "public"."usdt_received"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
DROP INDEX "payouts_late_idx";--> statement-breakpoint
CREATE UNIQUE INDEX "payouts_late_idx" ON "payouts" USING btree ("payment_id") WHERE "payouts"."item_id" is null and "payouts"."received_id" is null;
