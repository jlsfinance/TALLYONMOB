-- Allow users with Ledgers:Edit permission to queue and update LEDGER_PHONE_UPDATE
-- entries in pending_transactions without widening voucher write permissions.

DO $$
BEGIN
    IF to_regclass('public.pending_transactions') IS NOT NULL THEN
        DROP POLICY IF EXISTS rbac_pending_tx_insert ON public.pending_transactions;
        CREATE POLICY rbac_pending_tx_insert ON public.pending_transactions
            FOR INSERT TO authenticated
            WITH CHECK (
                CASE
                    WHEN transaction_type = 'VOUCHER_DELETE'
                        THEN public.user_has_company_permission(company_id, 'Vouchers', 'Delete')
                    WHEN transaction_type = 'VOUCHER_EDIT'
                        THEN public.user_has_company_permission(company_id, 'Vouchers', 'Edit')
                    WHEN transaction_type = 'LEDGER_PHONE_UPDATE'
                        THEN public.user_has_company_permission(company_id, 'Ledgers', 'Edit')
                    ELSE public.user_has_company_permission(company_id, 'Vouchers', 'Create')
                END
            );

        DROP POLICY IF EXISTS rbac_pending_tx_update ON public.pending_transactions;
        CREATE POLICY rbac_pending_tx_update ON public.pending_transactions
            FOR UPDATE TO authenticated
            USING (
                CASE
                    WHEN transaction_type = 'VOUCHER_DELETE'
                        THEN public.user_has_company_permission(company_id, 'Vouchers', 'Delete')
                    WHEN transaction_type = 'LEDGER_PHONE_UPDATE'
                        THEN public.user_has_company_permission(company_id, 'Ledgers', 'Edit')
                    ELSE public.user_has_company_permission(company_id, 'Vouchers', 'Edit')
                END
            )
            WITH CHECK (
                CASE
                    WHEN transaction_type = 'VOUCHER_DELETE'
                        THEN public.user_has_company_permission(company_id, 'Vouchers', 'Delete')
                    WHEN transaction_type = 'LEDGER_PHONE_UPDATE'
                        THEN public.user_has_company_permission(company_id, 'Ledgers', 'Edit')
                    ELSE public.user_has_company_permission(company_id, 'Vouchers', 'Edit')
                END
            );
    END IF;
END $$;
