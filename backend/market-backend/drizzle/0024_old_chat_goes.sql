-- The chat from before 0023. All chats live in the schema "chat" now, and nothing reads or writes these tables any more.
-- No CASCADE on purpose: if something still hung on one of them, this has to fail instead of taking it along.
DROP TABLE "public"."chat_messages";--> statement-breakpoint
DROP TABLE "public"."chat_members";--> statement-breakpoint
DROP TABLE "public"."chat_servers";--> statement-breakpoint
DROP TABLE "public"."room_messages";--> statement-breakpoint
DROP TABLE "public"."room_members";--> statement-breakpoint
DROP TABLE "public"."rooms";--> statement-breakpoint
DROP TABLE "public"."order_discussions";--> statement-breakpoint
DROP TABLE "public"."store_messages";--> statement-breakpoint
DROP TABLE "public"."store_conversations";
