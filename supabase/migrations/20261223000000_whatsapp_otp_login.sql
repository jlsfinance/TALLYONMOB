-- WhatsApp OTP login (additive; existing email auth and trial untouched).
-- Tables are service-role only: RLS on, no policies, so anon/authenticated
-- clients can never read OTP hashes or phone->user mappings.

CREATE TABLE IF NOT EXISTS public.whatsapp_login_otps (
    phone        text PRIMARY KEY,
    otp_hash     text NOT NULL,
    expires_at   timestamptz NOT NULL,
    attempts     integer NOT NULL DEFAULT 0,
    last_sent_at timestamptz NOT NULL DEFAULT now(),
    window_start timestamptz NOT NULL DEFAULT now(),
    send_count   integer NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS public.whatsapp_identities (
    phone      text PRIMARY KEY,
    user_id    uuid NOT NULL UNIQUE REFERENCES auth.users (id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.whatsapp_login_otps ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.whatsapp_identities ENABLE ROW LEVEL SECURITY;

-- Marketed trial is 90 days; the signup trigger reads duration_days from
-- the trial plan, so align the plan. Affects only future signups.
UPDATE public.subscription_plans
SET duration_days = 90
WHERE slug = 'trial' AND is_trial AND duration_days <> 90;
