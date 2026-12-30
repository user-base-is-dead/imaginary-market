-- Sellers may leave out where a product works. Nothing is filled in for them.
ALTER TABLE products ALTER COLUMN region SET DEFAULT '';
