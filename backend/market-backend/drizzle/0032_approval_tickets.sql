-- Listing and category approvals become support tickets, each with its own ID.
ALTER TABLE support_threads ADD COLUMN kind text NOT NULL DEFAULT 'support',
 ADD COLUMN ref_id uuid,
 ADD COLUMN outcome text NOT NULL DEFAULT '';
--> statement-breakpoint
-- The chats admins had opened about category requests are their tickets from now on.
UPDATE support_threads t SET kind='category', ref_id=r.id FROM category_requests r WHERE r.thread_id=t.id;
--> statement-breakpoint
UPDATE support_threads t SET status='closed', closed_at=coalesce(r.reviewed_at,now()), close_reason=r.note, admin_unread=0
 FROM category_requests r WHERE t.kind='category' AND t.ref_id=r.id AND r.status<>'pending' AND t.status<>'closed';
--> statement-breakpoint
UPDATE support_threads t SET outcome=r.status FROM category_requests r WHERE t.kind='category' AND t.ref_id=r.id AND r.status<>'pending';
--> statement-breakpoint
CREATE INDEX support_threads_ref_idx ON support_threads(kind,ref_id);
--> statement-breakpoint
-- At most one open ticket about the same thing.
CREATE UNIQUE INDEX support_threads_one_open ON support_threads(kind,ref_id) WHERE ref_id IS NOT NULL AND status<>'closed';
--> statement-breakpoint
-- Requests that still wait get their ticket now.
INSERT INTO support_threads(user_id,kind,ref_id,subject,status,agent_name,admin_unread,last_at,created_at)
 SELECT r.user_id,'category',r.id,'Category request: '||r.name,'pending','Support',1,now(),r.created_at FROM category_requests r
 WHERE r.status='pending' AND NOT EXISTS (SELECT 1 FROM support_threads t WHERE t.kind='category' AND t.ref_id=r.id AND t.status<>'closed');
--> statement-breakpoint
INSERT INTO support_messages(thread_id,author_id,body,created_at)
 SELECT t.id,r.user_id,concat_ws(E'\n\n',r.reason,'What I will sell: '||r.sells,'Source and delivery: '||r.process,'Links: '||nullif(r.links,'')),r.created_at
 FROM support_threads t JOIN category_requests r ON r.id=t.ref_id
 WHERE t.kind='category' AND NOT EXISTS (SELECT 1 FROM support_messages m WHERE m.thread_id=t.id);
--> statement-breakpoint
UPDATE category_requests r SET thread_id=t.id FROM support_threads t WHERE t.kind='category' AND t.ref_id=r.id AND t.status<>'closed';
--> statement-breakpoint
-- So do listings that wait, and those that already have a review chat keep it.
INSERT INTO support_threads(user_id,kind,ref_id,subject,status,outcome,agent_name,admin_unread,last_at,closed_at,created_at)
 SELECT s.owner_id,'listing',p.id,left('Listing approval: '||p.title,120),
  CASE WHEN p.review_state='pending' AND p.status='draft' THEN 'pending' ELSE 'closed' END,
  CASE p.review_state WHEN 'approved' THEN 'approved' WHEN 'changes' THEN 'declined' ELSE '' END,
  'Support',CASE WHEN p.review_state='pending' AND p.status='draft' THEN 1 ELSE 0 END,
  coalesce(m.last,p.updated_at),CASE WHEN p.review_state='pending' AND p.status='draft' THEN NULL ELSE coalesce(m.last,p.updated_at) END,coalesce(m.first,p.updated_at)
 FROM products p JOIN stores s ON s.id=p.store_id
 LEFT JOIN (SELECT product_id,min(at) AS first,max(at) AS last FROM listing_messages GROUP BY product_id) m ON m.product_id=p.id
 WHERE NOT p.retired AND (m.product_id IS NOT NULL OR (p.review_state='pending' AND p.status='draft'));
--> statement-breakpoint
INSERT INTO support_messages(thread_id,author_id,body,created_at)
 SELECT t.id,t.user_id,'Please review my listing “'||p.title||'”.',t.created_at FROM support_threads t JOIN products p ON p.id=t.ref_id WHERE t.kind='listing';
--> statement-breakpoint
INSERT INTO support_messages(thread_id,author_id,from_admin,agent_name,body,created_at)
 SELECT t.id,(SELECT u.id FROM users u WHERE u.id=l.author),l.staff,CASE WHEN l.staff THEN 'Support' ELSE '' END,l.message,l.at
 FROM listing_messages l JOIN support_threads t ON t.kind='listing' AND t.ref_id=l.product_id ORDER BY l.id;
