-- A seller sees the ticket about an approval only once an admin has written in it.
ALTER TABLE support_threads ADD COLUMN shared boolean NOT NULL DEFAULT true;
--> statement-breakpoint
UPDATE support_threads t SET shared=false WHERE kind<>'support' AND NOT EXISTS (SELECT 1 FROM support_messages m WHERE m.thread_id=t.id AND m.from_admin);
