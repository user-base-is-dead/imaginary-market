CREATE INDEX "mail_by_time" ON "admin_mail" USING btree ("created_at" DESC NULLS LAST,"id");--> statement-breakpoint
CREATE INDEX "mail_unread" ON "admin_mail" USING btree ("id") WHERE not "admin_mail"."seen" and not "admin_mail"."sent" and "admin_mail"."deleted" is null and not "admin_mail"."archived";
--> statement-breakpoint
INSERT INTO chat_servers (name) SELECT 'General' WHERE NOT EXISTS (SELECT 1 FROM chat_servers);

