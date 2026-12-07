-- Period-accurate financial statement aggregation RPCs (P&L, Balance Sheet, Trial Balance).
-- Uses SECURITY INVOKER so existing RLS policies on ledgers, vouchers, voucher_ledger_entries,
-- stock_items, and voucher_stock_entries continue to enforce company & RBAC access.

CREATE INDEX IF NOT EXISTS idx_vle_company_active_voucher
  ON public.voucher_ledger_entries (company_id, voucher_id)
  WHERE is_deleted = false;

CREATE INDEX IF NOT EXISTS idx_vouchers_company_active_date
  ON public.vouchers (company_id, voucher_date)
  WHERE is_deleted = false;

CREATE OR REPLACE FUNCTION public.report_ledger_period_summary(
  p_company_id text,
  p_from_date date,
  p_to_date date
)
RETURNS TABLE(
  ledger_id text,
  ledger_name text,
  parent_group text,
  is_revenue boolean,
  master_opening numeric,
  master_current numeric,
  period_debit numeric,
  period_credit numeric,
  fy_before_from_net numeric,
  from_onward_net numeric,
  after_to_net numeric,
  all_entries_net numeric,
  period_entry_count bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH params AS (
    SELECT
      p_company_id AS company_id,
      p_from_date AS from_date,
      p_to_date AS to_date,
      CASE
        WHEN EXTRACT(MONTH FROM p_from_date) >= 4
          THEN make_date(EXTRACT(YEAR FROM p_from_date)::int, 4, 1)
        ELSE make_date(EXTRACT(YEAR FROM p_from_date)::int - 1, 4, 1)
      END AS fy_start
    WHERE p_company_id IS NOT NULL
      AND p_from_date IS NOT NULL
      AND p_to_date IS NOT NULL
      AND p_from_date <= p_to_date
  ),
  vle_rows AS (
    SELECT
      lower(trim(e.ledger_name)) AS key_name,
      trim(e.ledger_name) AS raw_name,
      COALESCE(v.voucher_date, v.vch_date) AS vdate,
      ABS(COALESCE(e.amount, 0)) AS amt,
      e.is_debit
    FROM params p
    JOIN public.voucher_ledger_entries e
      ON e.company_id = p.company_id
     AND e.is_deleted = false
    JOIN public.vouchers v
      ON v.id = e.voucher_id
     AND v.company_id = p.company_id
     AND v.is_deleted = false
    WHERE COALESCE(v.is_cancelled, false) = false
      AND COALESCE(v.is_optional, false) = false
      AND COALESCE(v.voucher_date, v.vch_date) IS NOT NULL
      AND NULLIF(trim(e.ledger_name), '') IS NOT NULL
  ),
  vle_agg AS (
    SELECT
      r.key_name,
      min(r.raw_name) AS any_name,
      COALESCE(SUM(r.amt) FILTER (WHERE r.vdate >= p.from_date AND r.vdate <= p.to_date AND r.is_debit), 0) AS period_debit,
      COALESCE(SUM(r.amt) FILTER (WHERE r.vdate >= p.from_date AND r.vdate <= p.to_date AND NOT r.is_debit), 0) AS period_credit,
      COALESCE(SUM(CASE WHEN r.is_debit THEN r.amt ELSE -r.amt END) FILTER (WHERE r.vdate >= p.fy_start AND r.vdate < p.from_date), 0) AS fy_before_from_net,
      COALESCE(SUM(CASE WHEN r.is_debit THEN r.amt ELSE -r.amt END) FILTER (WHERE r.vdate >= p.from_date), 0) AS from_onward_net,
      COALESCE(SUM(CASE WHEN r.is_debit THEN r.amt ELSE -r.amt END) FILTER (WHERE r.vdate > p.to_date), 0) AS after_to_net,
      COALESCE(SUM(CASE WHEN r.is_debit THEN r.amt ELSE -r.amt END), 0) AS all_entries_net,
      COUNT(*) FILTER (WHERE r.vdate >= p.from_date AND r.vdate <= p.to_date) AS period_entry_count
    FROM vle_rows r
    CROSS JOIN params p
    GROUP BY r.key_name
  ),
  active_ledgers AS (
    SELECT DISTINCT ON (lower(trim(l.name)))
      lower(trim(l.name)) AS key_name,
      l.id AS ledger_id,
      trim(l.name) AS ledger_name,
      COALESCE(
        NULLIF(trim(l.parent), ''),
        NULLIF(trim(l.parent_group), ''),
        NULLIF(trim(l.ledger_group), ''),
        NULLIF(trim(l.ledger_type), ''),
        ''
      ) AS parent_group,
      COALESCE(l.is_revenue, false) AS is_revenue,
      COALESCE(l.opening_balance, 0) AS master_opening,
      COALESCE(l.current_balance, l.closing_balance, l.opening_balance, 0) AS master_current
    FROM params p
    JOIN public.ledgers l
      ON l.company_id = p.company_id
     AND l.is_deleted = false
    WHERE NULLIF(trim(l.name), '') IS NOT NULL
    ORDER BY lower(trim(l.name)), l.updated_at DESC NULLS LAST, l.id
  )
  SELECT
    al.ledger_id,
    COALESCE(al.ledger_name, va.any_name) AS ledger_name,
    COALESCE(al.parent_group, '') AS parent_group,
    COALESCE(al.is_revenue, false) AS is_revenue,
    COALESCE(al.master_opening, 0) AS master_opening,
    COALESCE(al.master_current, 0) AS master_current,
    COALESCE(va.period_debit, 0) AS period_debit,
    COALESCE(va.period_credit, 0) AS period_credit,
    COALESCE(va.fy_before_from_net, 0) AS fy_before_from_net,
    COALESCE(va.from_onward_net, 0) AS from_onward_net,
    COALESCE(va.after_to_net, 0) AS after_to_net,
    COALESCE(va.all_entries_net, 0) AS all_entries_net,
    COALESCE(va.period_entry_count, 0)::bigint AS period_entry_count
  FROM active_ledgers al
  FULL OUTER JOIN vle_agg va ON va.key_name = al.key_name
  ORDER BY COALESCE(al.ledger_name, va.any_name);
$$;

REVOKE ALL ON FUNCTION public.report_ledger_period_summary(text, date, date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.report_ledger_period_summary(text, date, date) TO authenticated;

CREATE OR REPLACE FUNCTION public.report_stock_valuation_as_of(
  p_company_id text,
  p_from_date date,
  p_to_date date
)
RETURNS TABLE(
  snapshot_opening_value numeric,
  snapshot_closing_value numeric,
  reconstructed_opening_value numeric,
  reconstructed_closing_value numeric,
  has_movements_after_to boolean,
  item_count bigint
)
LANGUAGE sql
STABLE
SECURITY INVOKER
SET search_path = ''
AS $$
  WITH params AS (
    SELECT
      p_company_id AS company_id,
      p_from_date AS from_date,
      p_to_date AS to_date
    WHERE p_company_id IS NOT NULL
      AND p_from_date IS NOT NULL
      AND p_to_date IS NOT NULL
      AND p_from_date <= p_to_date
  ),
  vse_rows AS (
    SELECT
      lower(trim(e.stock_item_name)) AS key_name,
      COALESCE(v.voucher_date, v.vch_date) AS vdate,
      ABS(COALESCE(e.quantity, 0)) AS qty,
      COALESCE(
        e.is_inward,
        v.voucher_type IN ('Purchase', 'Purchase Invoice', 'Receipt Note', 'Credit Note', 'Material In')
      ) AS is_inward
    FROM params p
    JOIN public.voucher_stock_entries e
      ON e.company_id = p.company_id
     AND e.is_deleted = false
    JOIN public.vouchers v
      ON v.id = e.voucher_id
     AND v.company_id = p.company_id
     AND v.is_deleted = false
    WHERE COALESCE(v.is_cancelled, false) = false
      AND COALESCE(v.is_optional, false) = false
      AND COALESCE(v.voucher_date, v.vch_date) IS NOT NULL
      AND NULLIF(trim(e.stock_item_name), '') IS NOT NULL
  ),
  vse_agg AS (
    SELECT
      r.key_name,
      COALESCE(SUM(CASE WHEN r.is_inward THEN r.qty ELSE -r.qty END) FILTER (WHERE r.vdate >= p.from_date), 0) AS net_qty_from_onward,
      COALESCE(SUM(CASE WHEN r.is_inward THEN r.qty ELSE -r.qty END) FILTER (WHERE r.vdate > p.to_date), 0) AS net_qty_after_to,
      BOOL_OR(r.vdate > p.to_date) AS has_movements_after_to
    FROM vse_rows r
    CROSS JOIN params p
    GROUP BY r.key_name
  ),
  items AS (
    SELECT
      s.id,
      COALESCE(s.opening_stock, 0) AS opening_stock,
      COALESCE(s.current_stock, 0) AS current_stock,
      COALESCE(s.opening_value, 0) AS opening_value,
      COALESCE(s.closing_value, 0) AS closing_value,
      CASE
        WHEN COALESCE(s.current_stock, 0) <> 0 AND COALESCE(s.closing_value, 0) <> 0
          THEN ABS(s.closing_value / s.current_stock)
        WHEN COALESCE(s.rate, 0) <> 0
          THEN ABS(s.rate)
        WHEN COALESCE(s.opening_stock, 0) <> 0 AND COALESCE(s.opening_value, 0) <> 0
          THEN ABS(s.opening_value / s.opening_stock)
        ELSE 0
      END AS unit_rate,
      COALESCE(m.net_qty_from_onward, 0) AS net_qty_from_onward,
      COALESCE(m.net_qty_after_to, 0) AS net_qty_after_to,
      COALESCE(m.has_movements_after_to, false) AS has_movements_after_to
    FROM params p
    JOIN public.stock_items s
      ON s.company_id = p.company_id
     AND s.is_deleted = false
    LEFT JOIN vse_agg m
      ON m.key_name = lower(trim(s.name))
  )
  SELECT
    COALESCE(SUM(
      CASE
        WHEN i.opening_value <> 0 THEN i.opening_value
        ELSE GREATEST(0, i.opening_stock) * i.unit_rate
      END
    ), 0)::numeric AS snapshot_opening_value,
    COALESCE(SUM(
      CASE
        WHEN i.closing_value <> 0 THEN i.closing_value
        ELSE GREATEST(0, i.current_stock) * i.unit_rate
      END
    ), 0)::numeric AS snapshot_closing_value,
    COALESCE(SUM(GREATEST(0, i.current_stock - i.net_qty_from_onward) * i.unit_rate), 0)::numeric AS reconstructed_opening_value,
    COALESCE(SUM(GREATEST(0, i.current_stock - i.net_qty_after_to) * i.unit_rate), 0)::numeric AS reconstructed_closing_value,
    COALESCE(BOOL_OR(i.has_movements_after_to), false) AS has_movements_after_to,
    COUNT(*)::bigint AS item_count
  FROM items i;
$$;

REVOKE ALL ON FUNCTION public.report_stock_valuation_as_of(text, date, date) FROM public, anon;
GRANT EXECUTE ON FUNCTION public.report_stock_valuation_as_of(text, date, date) TO authenticated;

NOTIFY pgrst, 'reload schema';
