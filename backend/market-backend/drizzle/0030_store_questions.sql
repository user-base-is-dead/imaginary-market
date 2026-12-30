-- Capture the question at the time it is sent. Later replies must never
-- change which instructions the seller sees in an earlier notification.
CREATE FUNCTION market_store_question() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE question text;
BEGIN
  SELECT application_messages->-1->>'text' INTO question
  FROM stores WHERE id=NEW.target AND owner_id=NEW.recipient
    AND application_messages->-1->>'by'='admin';
  IF coalesce(question, '') <> '' THEN
    NEW.kind := 'action';
    NEW.detail := replace(NEW.detail, 'New store application message', 'Store review · ' || question);
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER store_question_notice BEFORE INSERT ON activity_log
  FOR EACH ROW WHEN (NEW.kind='activity' AND NEW.detail LIKE '%New store application message%')
  EXECUTE FUNCTION market_store_question();
