ALTER TABLE public.ledgers
    ADD COLUMN IF NOT EXISTS tally_party_details jsonb;
ALTER TABLE public.voucher_stock_entries
    ADD COLUMN IF NOT EXISTS item_description text;
