ALTER TABLE "wallet_sends" ADD COLUMN "fee_wei" text;--> statement-breakpoint
UPDATE "wallet_sends" SET "fee_wei" = "payouts"."fee_wei" FROM "payouts" WHERE "payouts"."tx_hash" = "wallet_sends"."hash";
