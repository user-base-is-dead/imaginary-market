-- A listing can leave and re-enter review, even after a change of title.
-- Keep the publication marker on the listing, independent of who follows today.
ALTER TABLE products ADD COLUMN released boolean NOT NULL DEFAULT false;
--> statement-breakpoint
UPDATE products SET released = true
WHERE status IN ('active', 'hidden') OR review_state = 'approved' OR sold_count > 0
   OR id IN (SELECT target FROM activity_log WHERE detail LIKE '%→ active%');
--> statement-breakpoint
ALTER TABLE activity_log ADD COLUMN kind text NOT NULL DEFAULT 'activity';
--> statement-breakpoint
CREATE FUNCTION notify_store_release() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE shop stores%ROWTYPE;
BEGIN
  SELECT * INTO shop FROM stores WHERE id = NEW.store_id AND status = 'approved';
  IF NOT FOUND OR NOT EXISTS (
    SELECT 1 FROM variants WHERE product_id = NEW.id AND NOT archived
  ) THEN
    RETURN NEW;
  END IF;

  -- Also mark releases with zero followers, so a later pause/resume stays quiet.
  NEW.released := true;
  INSERT INTO activity_log (recipient, kind, subject, target, detail)
    SELECT user_id, 'product_release', shop.name, NEW.id, NEW.title
    FROM store_follows WHERE store_id = shop.id AND user_id <> shop.owner_id;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER store_product_release BEFORE UPDATE OF status, review_state ON products
FOR EACH ROW WHEN (
  NOT OLD.released AND NEW.status = 'active' AND NEW.review_state = 'approved' AND NOT NEW.retired
) EXECUTE FUNCTION notify_store_release();
