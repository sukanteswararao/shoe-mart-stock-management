-- Optional SQL Migration for Shoe Mart Upgrade
-- NOTE: The upgraded web app works IMMEDIATELY with your existing Supabase tables
-- because new metadata (nickname, mrp, itemType, qualityTier, barcodes) is safely
-- stored inside the existing `sizes_stock` JSONB column under `sizes_stock.meta`.
-- Run this SQL only if you also want dedicated queryable columns in Supabase Studio.

ALTER TABLE public.products
  ADD COLUMN IF NOT EXISTS nickname TEXT DEFAULT '',
  ADD COLUMN IF NOT EXISTS mrp NUMERIC(10, 2) DEFAULT 0,
  ADD COLUMN IF NOT EXISTS item_type TEXT DEFAULT 'Box',
  ADD COLUMN IF NOT EXISTS quality_tier TEXT DEFAULT 'Company',
  ADD COLUMN IF NOT EXISTS barcodes TEXT[] DEFAULT ARRAY[]::TEXT[];

-- Optional index for faster article lookups
CREATE INDEX IF NOT EXISTS idx_products_article_number
  ON public.products (LOWER(article_number));
