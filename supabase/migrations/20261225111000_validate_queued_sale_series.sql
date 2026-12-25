-- Changing a queued sale's series must use the same lock as queue_series_invoice.
-- The trigger runs under the editor's existing row access and never inserts a voucher.
create function public.validate_queued_sale_series() returns trigger
language plpgsql security invoker set search_path='' as $$
declare
  p_invoice jsonb := new.voucher_data;
  p_company text := new.company_id;
  d date := (p_invoice->>'voucher_date')::date;
  fy date := make_date(extract(year from d - interval '3 months')::int,4,1);
  n text := trim(p_invoice->>'voucher_number');
  k text := p_invoice->>'voucher_type_name';
  selected_series text := p_invoice->>'voucher_number_series';
  options_exist boolean := false;
  choice_found boolean := false;
  opt record;
  tail text;
  allowed_types text[] := array[]::text[];
  auto_number boolean := false;
begin
  if d is null or n is null or n !~ '^[A-Za-z0-9/-]{1,16}$' or k is null or selected_series is null
    then raise invalid_parameter_value using message='Invalid invoice number or series'; end if;
  perform pg_advisory_xact_lock(7841,hashtext(p_company));
  for opt in select * from public.invoice_series_options(p_company,d,null) loop
    options_exist := true;
    allowed_types := array_append(allowed_types,opt.kind);
    tail := regexp_replace(substr(opt.next_number,length(opt.prefix)+1),'^[0-9]+','');
    if opt.kind=k and opt.series=selected_series and (opt.next_number is null or
        (left(n,length(opt.prefix))=opt.prefix and right(n,length(tail))=tail
         and substr(n,length(opt.prefix)+1,greatest(0,length(n)-length(opt.prefix)-length(tail))) ~ '^[0-9]+$')) then
      choice_found := true;
      auto_number := coalesce(lower(trim(opt.numbering)) in ('automatic','auto'),false);
    end if;
  end loop;
  if not choice_found and (options_exist or k<>'Sales' or selected_series<>'Default')
    then raise invalid_parameter_value using message='Review invoice series'; end if;

  if exists(select from public.vouchers v where company_id=p_company and voucher_date>=fy
        and voucher_date<fy+interval '1 year' and lower(trim(v.voucher_number))=lower(n)
        and (v.voucher_type=k or v.voucher_type=any(allowed_types) or lower(v.voucher_type) in ('sales','sale','tax invoice','retail invoice','sales invoice')
          or v.voucher_type in (select name from public.voucher_types where company_id=p_company and lower(parent)='sales')))
    or exists(select from public.pending_transactions t where t.id<>old.id and t.company_id=p_company
        and lower(t.transaction_type)='sales' and coalesce(t.status,'') not in ('cancelled','deleted')
        and left(coalesce(t.voucher_data->>'voucher_date',t.voucher_data->>'date'),10)
          between to_char(fy,'YYYY-MM-DD') and to_char(fy+interval '1 year - 1 day','YYYY-MM-DD')
        and (lower(trim(coalesce(t.voucher_data->>'voucher_number',t.voucher_data->>'invoiceNumber')))=lower(n)
          or (t.voucher_data->>'syncora_series'='1' and lower(t.tally_voucher_number)=lower(n))))
    then raise unique_violation using message='Invoice number already used'; end if;

  new.voucher_data := p_invoice || jsonb_build_object('voucher_type',k,'invoiceNumber',n,
      'voucher_number',n,'tally_auto_number',auto_number);
  return new;
end $$;
revoke all on function public.validate_queued_sale_series() from public,anon,authenticated;
create trigger validate_queued_sale_series before update of voucher_data on public.pending_transactions
for each row when (
  old.status in ('pending','failed') and new.status='pending' and new.transaction_type='Sales'
  and old.voucher_data->>'syncora_series'='1' and new.voucher_data->>'syncora_series'='1'
  and (old.voucher_data->>'voucher_type_name' is distinct from new.voucher_data->>'voucher_type_name'
    or old.voucher_data->>'voucher_number_series' is distinct from new.voucher_data->>'voucher_number_series'
    or old.voucher_data->>'voucher_number' is distinct from new.voucher_data->>'voucher_number')
) execute function public.validate_queued_sale_series();
