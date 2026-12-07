-- Security Hardening Migration:
-- 1. Replace 19 cross-tenant auth_all / Allow-all RLS policies with strict tenant & user isolation.
-- 2. Remove anon email_queue insert policy.
-- 3. Guard _write_rbac_audit_log and revoke PUBLIC/anon EXECUTE on SECURITY DEFINER & helper RPCs.
-- 4. Pin search_path on all 14 functions flagged by Supabase advisor 0011.
-- 5. Standardize hardcoded admin email RLS policies to public.is_platform_admin(auth.uid()).
-- 6. Set file size limit on downloads bucket.

-- ============================================================================
-- 1A. Drop redundant cross-tenant auth_all policies on owner-scoped tables
-- ============================================================================
DROP POLICY IF EXISTS "auth_all" ON public.bank_ledger_mappings;
DROP POLICY IF EXISTS "auth_all" ON public.gst_automation_runs;
DROP POLICY IF EXISTS "auth_all" ON public.imported_invoices;
DROP POLICY IF EXISTS "auth_all" ON public.recurring_invoices;

DROP POLICY IF EXISTS "recurring_invoices_select" ON public.recurring_invoices;
CREATE POLICY "recurring_invoices_select"
  ON public.recurring_invoices
  FOR SELECT
  TO authenticated
  USING (
    owner_id = auth.uid()
    OR NULLIF(created_by, '') = auth.uid()::text
    OR (company_id IS NOT NULL AND public.sync_user_can_access_company(company_id))
  );

-- ============================================================================
-- 1B. Replace permissive auth_all / Allow-all policies on 12 company tables
-- ============================================================================
DO $$
DECLARE
  tbl text;
  company_tables text[] := ARRAY[
    'approval_delegations',
    'approval_items',
    'approval_rules',
    'company_settings',
    'eway_bills',
    'notification_logs',
    'notification_settings',
    'notification_templates',
    'petty_cash_entries',
    'sales_visits',
    'tds_tcs_entries',
    'team_members'
  ];
BEGIN
  FOREACH tbl IN ARRAY company_tables LOOP
    EXECUTE format('DROP POLICY IF EXISTS "auth_all" ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "Allow all for authenticated" ON public.%I;', tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_company_select" ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_company_insert" ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_company_update" ON public.%I;', tbl, tbl);
    EXECUTE format('DROP POLICY IF EXISTS "%s_company_delete" ON public.%I;', tbl, tbl);

    EXECUTE format(
      'CREATE POLICY "%s_company_select" ON public.%I FOR SELECT TO authenticated USING (public.sync_user_can_access_company(company_id));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY "%s_company_insert" ON public.%I FOR INSERT TO authenticated WITH CHECK (public.sync_user_can_write_company(company_id));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY "%s_company_update" ON public.%I FOR UPDATE TO authenticated USING (public.sync_user_can_write_company(company_id)) WITH CHECK (public.sync_user_can_write_company(company_id));',
      tbl, tbl
    );
    EXECUTE format(
      'CREATE POLICY "%s_company_delete" ON public.%I FOR DELETE TO authenticated USING (public.sync_user_can_write_company(company_id));',
      tbl, tbl
    );
  END LOOP;
END $$;

-- ============================================================================
-- 1C. Replace permissive policies on 3 user-scoped tables
-- ============================================================================
DROP POLICY IF EXISTS "auth_all_activity_stats" ON public.user_activity_stats;
DROP POLICY IF EXISTS "user_activity_stats_select" ON public.user_activity_stats;
DROP POLICY IF EXISTS "user_activity_stats_insert" ON public.user_activity_stats;
DROP POLICY IF EXISTS "user_activity_stats_update" ON public.user_activity_stats;
DROP POLICY IF EXISTS "user_activity_stats_delete" ON public.user_activity_stats;

CREATE POLICY "user_activity_stats_select"
  ON public.user_activity_stats
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_admin(auth.uid()));

CREATE POLICY "user_activity_stats_insert"
  ON public.user_activity_stats
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "user_activity_stats_update"
  ON public.user_activity_stats
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "user_activity_stats_delete"
  ON public.user_activity_stats
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS "auth_all_user_sessions" ON public.user_sessions;
DROP POLICY IF EXISTS "user_sessions_select" ON public.user_sessions;
DROP POLICY IF EXISTS "user_sessions_insert" ON public.user_sessions;
DROP POLICY IF EXISTS "user_sessions_update" ON public.user_sessions;
DROP POLICY IF EXISTS "user_sessions_delete" ON public.user_sessions;

CREATE POLICY "user_sessions_select"
  ON public.user_sessions
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_admin(auth.uid()));

CREATE POLICY "user_sessions_insert"
  ON public.user_sessions
  FOR INSERT
  TO authenticated
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "user_sessions_update"
  ON public.user_sessions
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

CREATE POLICY "user_sessions_delete"
  ON public.user_sessions
  FOR DELETE
  TO authenticated
  USING (user_id = auth.uid() OR public.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS "auth_all" ON public.user_devices;
DROP POLICY IF EXISTS "user_devices_select" ON public.user_devices;
DROP POLICY IF EXISTS "user_devices_insert" ON public.user_devices;
DROP POLICY IF EXISTS "user_devices_update" ON public.user_devices;
DROP POLICY IF EXISTS "user_devices_delete" ON public.user_devices;

CREATE POLICY "user_devices_select"
  ON public.user_devices
  FOR SELECT
  TO authenticated
  USING (
    user_id = auth.uid()::text
    OR (company_id IS NOT NULL AND public.sync_user_can_access_company(company_id))
    OR public.is_platform_admin(auth.uid())
  );

CREATE POLICY "user_devices_insert"
  ON public.user_devices
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()::text
    OR (user_id IS NULL AND company_id IS NOT NULL AND public.sync_user_can_write_company(company_id))
  );

CREATE POLICY "user_devices_update"
  ON public.user_devices
  FOR UPDATE
  TO authenticated
  USING (
    user_id = auth.uid()::text
    OR (company_id IS NOT NULL AND public.sync_user_can_write_company(company_id))
  )
  WITH CHECK (
    user_id = auth.uid()::text
    OR (user_id IS NULL AND company_id IS NOT NULL AND public.sync_user_can_write_company(company_id))
  );

CREATE POLICY "user_devices_delete"
  ON public.user_devices
  FOR DELETE
  TO authenticated
  USING (
    user_id = auth.uid()::text
    OR (company_id IS NOT NULL AND public.sync_user_can_write_company(company_id))
    OR public.is_platform_admin(auth.uid())
  );

-- ============================================================================
-- 2. Remove unauthenticated anon insert policy on email_queue
-- ============================================================================
DROP POLICY IF EXISTS "email_queue_contact_insert" ON public.email_queue;

-- ============================================================================
-- 3. Harden _write_rbac_audit_log & revoke PUBLIC/anon EXECUTE privileges
-- ============================================================================
CREATE OR REPLACE FUNCTION public._write_rbac_audit_log(
  p_company_id text,
  p_action text,
  p_entity_type text,
  p_entity_id text,
  p_entity_name text,
  p_details jsonb DEFAULT '{}'::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $function$
DECLARE
    v_email text;
    v_entity_uuid uuid;
    v_details jsonb := coalesce(p_details, '{}'::jsonb);
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Authentication required' USING ERRCODE = '42501';
    END IF;
    IF p_company_id IS NOT NULL AND NOT (
        public.sync_user_can_access_company(p_company_id)
        OR public.is_platform_admin(auth.uid())
    ) THEN
        RAISE EXCEPTION 'Not authorized for company' USING ERRCODE = '42501';
    END IF;

    SELECT u.email INTO v_email FROM auth.users u WHERE u.id = auth.uid();
    IF p_entity_id IS NOT NULL AND p_entity_id ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN
        v_entity_uuid := p_entity_id::uuid;
    ELSE
        v_entity_uuid := NULL;
        IF p_entity_id IS NOT NULL AND trim(p_entity_id) <> '' THEN
            v_details := v_details || jsonb_build_object('entity_ref', p_entity_id);
        END IF;
    END IF;

    INSERT INTO public.activity_logs (
        company_id, user_id, user_email, action, entity_type, entity_id, entity_name, details, created_at
    ) VALUES (
        p_company_id,
        auth.uid(),
        coalesce(v_email, auth.jwt() ->> 'email'),
        p_action,
        p_entity_type,
        v_entity_uuid,
        p_entity_name,
        v_details,
        now()
    );
EXCEPTION WHEN SQLSTATE '42501' THEN
    RAISE;
WHEN OTHERS THEN
    RAISE WARNING 'RBAC audit log failed: %', SQLERRM;
END;
$function$;

REVOKE ALL ON FUNCTION public._write_rbac_audit_log(text, text, text, text, text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public._write_rbac_audit_log(text, text, text, text, text, jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.activate_trial(text, text, text, text, text, text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.activate_trial(text, text, text, text, text, text, text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.find_missing_vouchers(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.find_missing_vouchers(text, jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.purge_deleted_vouchers(text, jsonb) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.purge_deleted_vouchers(text, jsonb) TO authenticated;

REVOKE ALL ON FUNCTION public.try_claim_tally_serial(text, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.try_claim_tally_serial(text, text, text) TO authenticated;

-- Trigger functions do not need PUBLIC/anon/authenticated EXECUTE privileges
REVOKE ALL ON FUNCTION public.guard_company_users_mutations() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_license_updates() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_team_invitations_mutations() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.guard_user_profiles_is_admin() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.prevent_duplicate_trial() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_company_owner_auto() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.set_user_license_email() FROM PUBLIC, anon, authenticated;

-- Helper & vector functions: restrict from PUBLIC/anon
REVOKE ALL ON FUNCTION public.delete_company_chunks(text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.delete_company_chunks(text, text) TO authenticated;

REVOKE ALL ON FUNCTION public.get_embedding_stats(text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_embedding_stats(text) TO authenticated;

REVOKE ALL ON FUNCTION public.match_documents(public.vector, text, integer, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_documents(public.vector, text, integer, double precision) TO authenticated;

REVOKE ALL ON FUNCTION public.match_documents_by_type(public.vector, text, text, integer, double precision) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.match_documents_by_type(public.vector, text, text, integer, double precision) TO authenticated;

REVOKE ALL ON FUNCTION public.upsert_activity_stat(uuid, text, text, text, integer) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.upsert_activity_stat(uuid, text, text, text, integer) TO authenticated;

REVOKE ALL ON FUNCTION public.cleanup_old_activity_logs() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.cleanup_old_activity_logs() TO authenticated;

-- ============================================================================
-- 4. Pin search_path on all 14 mutable search_path functions
-- ============================================================================
ALTER FUNCTION public.check_trial_eligibility(text, text, text, text, text) SET search_path = public, pg_temp;
ALTER FUNCTION public.cleanup_old_activity_logs() SET search_path = public, pg_temp;
ALTER FUNCTION public.delete_company_chunks(text, text) SET search_path = public, pg_temp;
ALTER FUNCTION public.generate_coupon_code() SET search_path = public, pg_temp;
ALTER FUNCTION public.generate_license_key(text) SET search_path = public, pg_temp;
ALTER FUNCTION public.get_embedding_stats(text) SET search_path = public, pg_temp;
ALTER FUNCTION public.match_documents(public.vector, text, integer, double precision) SET search_path = public, pg_temp;
ALTER FUNCTION public.match_documents_by_type(public.vector, text, text, integer, double precision) SET search_path = public, pg_temp;
ALTER FUNCTION public.prevent_deleted_record_resurrection() SET search_path = public, pg_temp;
ALTER FUNCTION public.set_company_owner_auto() SET search_path = public, pg_temp;
ALTER FUNCTION public.set_user_license_email() SET search_path = public, pg_temp;
ALTER FUNCTION public.tl_guid(text) SET search_path = public, pg_temp;
ALTER FUNCTION public.update_updated_at_column() SET search_path = public, pg_temp;
ALTER FUNCTION public.upsert_activity_stat(uuid, text, text, text, integer) SET search_path = public, pg_temp;

-- ============================================================================
-- 5. Standardize hardcoded admin email RLS policies to is_platform_admin(auth.uid())
-- ============================================================================
DROP POLICY IF EXISTS "admin_all_activity_logs" ON public.activity_logs;
CREATE POLICY "admin_all_activity_logs"
  ON public.activity_logs
  FOR ALL
  TO authenticated
  USING (public.is_platform_admin(auth.uid()))
  WITH CHECK (public.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS "admin_all_coupons" ON public.coupons;
CREATE POLICY "admin_all_coupons"
  ON public.coupons
  FOR ALL
  TO authenticated
  USING (public.is_platform_admin(auth.uid()))
  WITH CHECK (public.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS "admin_all_payments" ON public.payments;
CREATE POLICY "admin_all_payments"
  ON public.payments
  FOR ALL
  TO authenticated
  USING (public.is_platform_admin(auth.uid()))
  WITH CHECK (public.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS "admin_all_sales_leads" ON public.sales_leads;
CREATE POLICY "admin_all_sales_leads"
  ON public.sales_leads
  FOR ALL
  TO authenticated
  USING (public.is_platform_admin(auth.uid()))
  WITH CHECK (public.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS "admin_all_subscription_plans" ON public.subscription_plans;
CREATE POLICY "admin_all_subscription_plans"
  ON public.subscription_plans
  FOR ALL
  TO authenticated
  USING (public.is_platform_admin(auth.uid()))
  WITH CHECK (public.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS "admin_all_trial_history" ON public.trial_history;
CREATE POLICY "admin_all_trial_history"
  ON public.trial_history
  FOR ALL
  TO authenticated
  USING (public.is_platform_admin(auth.uid()))
  WITH CHECK (public.is_platform_admin(auth.uid()));

DROP POLICY IF EXISTS "admin_all_user_roles" ON public.user_roles;
CREATE POLICY "admin_all_user_roles"
  ON public.user_roles
  FOR ALL
  TO authenticated
  USING (public.is_platform_admin(auth.uid()))
  WITH CHECK (public.is_platform_admin(auth.uid()));

-- ============================================================================
-- 6. Set file size limit on public downloads bucket (200 MB)
-- ============================================================================
UPDATE storage.buckets
SET file_size_limit = 209715200
WHERE id = 'downloads' AND file_size_limit IS NULL;

NOTIFY pgrst, 'reload schema';
