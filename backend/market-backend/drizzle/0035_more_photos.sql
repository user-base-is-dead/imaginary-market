-- Up to seven photos besides the first one. The first stays in "image", which every list shows.
ALTER TABLE products ADD COLUMN images jsonb NOT NULL DEFAULT '[]'::jsonb;
