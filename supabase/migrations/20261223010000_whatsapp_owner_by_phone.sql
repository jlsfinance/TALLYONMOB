-- WhatsApp OTP login must land on the same account an older PC-connector
-- WhatsApp link already points to, never create a second account/trial for
-- the same number. syncora_private.whatsapp_links is not readable by the
-- service role, so expose only this owner lookup, service-role only.
-- Called only after the phone has been verified by OTP.

CREATE OR REPLACE FUNCTION public.syncora_whatsapp_owner_by_phone(p_phone text)
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT user_id
  FROM syncora_private.whatsapp_links
  WHERE phone = p_phone AND verified_at IS NOT NULL
$$;

REVOKE ALL ON FUNCTION public.syncora_whatsapp_owner_by_phone(text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.syncora_whatsapp_owner_by_phone(text) TO service_role;
