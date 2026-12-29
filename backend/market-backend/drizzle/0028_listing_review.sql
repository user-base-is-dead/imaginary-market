ALTER TABLE products ADD COLUMN review_state text NOT NULL DEFAULT 'new',
 ADD COLUMN retired boolean NOT NULL DEFAULT false,
 ADD COLUMN review_version integer NOT NULL DEFAULT 0;
--> statement-breakpoint
-- Existing live listings keep trading. New listings require individual review.
UPDATE products SET review_state='approved' WHERE status='active';
--> statement-breakpoint
CREATE TABLE listing_messages (
 id bigserial PRIMARY KEY, product_id uuid NOT NULL REFERENCES products ON DELETE CASCADE,
 author uuid NOT NULL, staff boolean NOT NULL, message text NOT NULL, at timestamptz DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX listing_thread ON listing_messages(product_id,id);
--> statement-breakpoint
CREATE TABLE delivery_units (
 id bigserial PRIMARY KEY, variant_id uuid NOT NULL REFERENCES variants ON DELETE CASCADE,
 fingerprint text UNIQUE NOT NULL, payload text NOT NULL, item_id uuid REFERENCES order_items ON DELETE CASCADE
);
--> statement-breakpoint
CREATE INDEX available_units ON delivery_units(variant_id,id) WHERE item_id IS NULL;
--> statement-breakpoint
CREATE INDEX assigned_units ON delivery_units(item_id);
--> statement-breakpoint
CREATE TABLE activity_log (
 id bigserial PRIMARY KEY, recipient uuid NOT NULL, actor uuid, subject text NOT NULL, target uuid NOT NULL,
 detail text NOT NULL, at timestamptz NOT NULL DEFAULT now(), seen boolean NOT NULL DEFAULT false
);
--> statement-breakpoint
CREATE INDEX account_activity ON activity_log(recipient,id DESC);
--> statement-breakpoint
CREATE FUNCTION market_activity() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE who uuid; label text; event text;
BEGIN
 IF TG_TABLE_NAME='users' THEN
  who:=NEW.id; label:='Account';
  event:=concat_ws(' · ',
   CASE WHEN OLD.username<>NEW.username THEN 'Username changed' END,
   CASE WHEN OLD.role<>NEW.role THEN OLD.role||' → '||NEW.role END,
   CASE WHEN OLD.muted<>NEW.muted THEN CASE WHEN NEW.muted THEN 'Chat muted' ELSE 'Chat restored' END END,
   CASE WHEN OLD.suspended_at IS DISTINCT FROM NEW.suspended_at THEN CASE WHEN NEW.suspended_at IS NULL THEN 'Account restored' ELSE 'Account suspended '||coalesce(NEW.suspend_reason,'') END END,
   CASE WHEN OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL THEN 'Account closed' END);
 ELSIF TG_TABLE_NAME='stores' THEN
  who:=NEW.owner_id; label:=NEW.name;
  event:=concat_ws(' · ',
   CASE WHEN OLD.status<>NEW.status THEN OLD.status||' → '||NEW.status||' '||NEW.review_note END,
   CASE WHEN OLD.verified<>NEW.verified THEN CASE WHEN NEW.verified THEN 'Verification granted' ELSE 'Verification removed' END END,
   CASE WHEN OLD.badges<>NEW.badges THEN 'Badges '||OLD.badges::text||' → '||NEW.badges::text END,
   CASE WHEN NEW.application_messages IS DISTINCT FROM OLD.application_messages AND NEW.application_messages->-1->>'by'='admin' THEN 'New store application message' END);
 ELSE
  SELECT owner_id INTO who FROM stores WHERE id=NEW.store_id;
  label:=NEW.title;
  event:=concat_ws(' · ',
   CASE WHEN NEW.retired AND NOT OLD.retired THEN 'Listing deleted' END,
   CASE WHEN OLD.review_state<>NEW.review_state THEN 'Review '||OLD.review_state||' → '||NEW.review_state END,
   CASE WHEN OLD.status<>NEW.status THEN OLD.status||' → '||NEW.status END);
 END IF;
 IF event<>'' AND who IS NOT NULL THEN
  INSERT INTO activity_log(recipient,actor,subject,target,detail) VALUES(who,nullif(current_setting('market.actor',true),'')::uuid,label,NEW.id,event);
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER account_activity_changes AFTER UPDATE ON users FOR EACH ROW EXECUTE FUNCTION market_activity();
--> statement-breakpoint
CREATE TRIGGER store_activity_changes AFTER UPDATE ON stores FOR EACH ROW EXECUTE FUNCTION market_activity();
--> statement-breakpoint
CREATE TRIGGER listing_activity_changes AFTER UPDATE OF review_state,status,retired ON products FOR EACH ROW EXECUTE FUNCTION market_activity();
