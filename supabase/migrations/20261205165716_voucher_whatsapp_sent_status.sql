ALTER TABLE public.vouchers
    ADD COLUMN IF NOT EXISTS whatsapp_sent_at timestamptz;
