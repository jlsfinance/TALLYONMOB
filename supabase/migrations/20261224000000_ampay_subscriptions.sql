BEGIN;
ALTER TABLE public.subscription_orders
  ADD COLUMN payment_provider text CHECK (payment_provider IN ('razorpay','ampay_test','ampay_live')),
  ADD COLUMN ampay_status text NOT NULL DEFAULT 'pending'
    CHECK (ampay_status IN ('pending','paid','failed','cancelled','expired'));
UPDATE public.subscription_orders SET payment_provider='razorpay' WHERE gateway_link_id IS NOT NULL;

CREATE TABLE public.ampay_deliveries (
  mode text NOT NULL, delivery text NOT NULL, order_id uuid NOT NULL REFERENCES public.subscription_orders(id),
  transaction_id text NOT NULL, outcome text NOT NULL, late_success boolean NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(mode,delivery)
);
ALTER TABLE public.ampay_deliveries ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.ampay_deliveries FROM PUBLIC, anon, authenticated;

CREATE FUNCTION public.apply_ampay_event(p_mode text,p_delivery text,p_order uuid,p_transaction text,
  p_amount bigint,p_currency text,p_status text,p_late boolean)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' SET statement_timeout='5s' AS $$
DECLARE o public.subscription_orders; l uuid; e timestamptz; r jsonb;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN RAISE EXCEPTION 'Access denied'; END IF;
  SELECT * INTO o FROM public.subscription_orders WHERE id=p_order FOR UPDATE;
  IF NOT FOUND OR p_mode IS NULL OR p_mode NOT IN ('live','test')
     OR o.payment_provider IS DISTINCT FROM 'ampay_'||p_mode
     OR nullif(p_transaction,'') IS NULL OR o.gateway_link_id IS DISTINCT FROM p_transaction
     OR o.amount_paise IS DISTINCT FROM p_amount OR p_currency IS DISTINCT FROM 'INR'
     OR nullif(trim(p_delivery),'') IS NULL OR p_status NOT IN ('paid','failed','cancelled','expired')
     OR (p_mode='test' AND p_late) THEN RAISE EXCEPTION 'Invalid payment'; END IF;
  INSERT INTO public.ampay_deliveries(mode,delivery,order_id,transaction_id,outcome,late_success)
    VALUES(p_mode,p_delivery,p_order,p_transaction,p_status,p_late) ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    IF NOT EXISTS (SELECT 1 FROM public.ampay_deliveries WHERE mode=p_mode AND delivery=p_delivery
       AND order_id=p_order AND transaction_id=p_transaction AND outcome=p_status)
       THEN RAISE EXCEPTION 'Delivery conflict'; END IF;
    RETURN jsonb_build_object('success',true,'duplicate',true);
  END IF;
  -- Payment wins over older failure events. A test checkout only records its first outcome.
  IF o.ampay_status <> 'pending' AND (p_mode='test' OR o.ampay_status='paid' OR p_status<>'paid') THEN
    RETURN jsonb_build_object('success',true,'ignored',true);
  END IF;
  UPDATE public.subscription_orders SET ampay_status=p_status WHERE id=o.id;
  IF p_mode='test' OR p_status<>'paid' THEN
    RETURN jsonb_build_object('success',true);
  END IF;
  IF o.status<>'pending' OR o.license_id IS NOT NULL THEN RAISE EXCEPTION 'Review payment'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended('lic-user:'||o.user_id::text,0));
  r:=public.subscription_access_for_user(o.user_id);
  IF r IS NULL OR r->>'status' IN ('blocked','suspended','revoked') THEN
    RAISE EXCEPTION 'Restricted account requires review';
  END IF;
  e:=greatest(now(),CASE WHEN coalesce((r->>'valid')::boolean,false)
    THEN (r->>'expiry_date')::timestamptz ELSE now() END)+make_interval(days=>o.duration_days);
  INSERT INTO public.user_licenses(user_id,plan_id,plan_slug,license_key,status,activation_date,starts_at,expiry_date,expires_at,created_at)
    VALUES(o.user_id,o.plan_id,o.plan_slug,public.generate_license_key(o.plan_slug),'active',now(),now(),e,e,clock_timestamp()) RETURNING id INTO l;
  INSERT INTO public.payments(user_id,plan_id,plan_slug,amount,final_amount,discount,discount_amount,total_amount,status,payment_method,
    payment_gateway,gateway_transaction_id,paid_at,license_id,coupon_id,coupon_code)
    VALUES(o.user_id,o.plan_id,o.plan_slug,o.price,o.amount_paise/100.0,o.discount,o.discount,o.amount_paise/100.0,
    'completed','ampay','ampay',p_transaction,now(),l,o.coupon_id,(SELECT code FROM public.coupons WHERE id=o.coupon_id));
  IF o.coupon_id IS NOT NULL THEN
    UPDATE public.coupons SET used_count=coalesce(used_count,0)+1 WHERE id=o.coupon_id;
    INSERT INTO public.coupon_usage(coupon_id,user_id,order_amount,discount_amount,license_id)
      VALUES(o.coupon_id,o.user_id,o.price,o.discount,l);
  END IF;
  UPDATE public.subscription_orders SET status='paid',gateway_payment_id=p_transaction,license_id=l WHERE id=o.id;
  RETURN jsonb_build_object('success',true);
END $$;
REVOKE ALL ON FUNCTION public.apply_ampay_event(text,text,uuid,text,bigint,text,text,boolean) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.apply_ampay_event(text,text,uuid,text,bigint,text,text,boolean) TO service_role;
COMMIT;
