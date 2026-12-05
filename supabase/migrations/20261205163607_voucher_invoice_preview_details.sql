ALTER TABLE public.vouchers
    ADD COLUMN IF NOT EXISTS tally_invoice_details jsonb;
