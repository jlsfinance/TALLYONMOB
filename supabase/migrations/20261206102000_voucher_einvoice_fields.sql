ALTER TABLE public.vouchers
    ADD COLUMN IF NOT EXISTS irn text,
    ADD COLUMN IF NOT EXISTS irn_ack_no text,
    ADD COLUMN IF NOT EXISTS irn_ack_date date,
    ADD COLUMN IF NOT EXISTS irn_qr_code text;
