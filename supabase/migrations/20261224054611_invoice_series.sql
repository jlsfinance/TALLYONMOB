-- Read through the caller's existing company RLS. Keep the queue's Sales
-- transaction category separate from the actual Tally voucher type.
create function public.invoice_series_options(p_company text, p_date date, p_party text default null)
returns table(kind text, series text, prefix text, next_number text, party_last date, numbering text)
language sql stable security invoker set search_path='' as $$
with bounds as (
  select make_date(extract(year from p_date - interval '3 months')::int,4,1) as start_date
), masters as (
  select name, max(numbering_method) as method
  from public.voucher_types where company_id=p_company and is_active is not false
    and (lower(trim(parent)) in ('sales','sale') or lower(name)='sales')
  group by name
), posted as (
  select v.voucher_type as k, coalesce(nullif(trim(v.tally_invoice_details->>'voucher_number_series'),''),'Default') as s,
    trim(v.voucher_number) as n, v.voucher_date as d,
    case when not coalesce(v.is_cancelled,false) and v.voucher_date<=p_date
      and lower(trim(coalesce(nullif(v.party_name,''),v.party_ledger_name)))=lower(trim(nullif(p_party,'')))
      then v.voucher_date end as matched
  from public.vouchers v cross join bounds b
  where v.company_id=p_company and v.voucher_date>=b.start_date-interval '1 year' and v.voucher_date<b.start_date+interval '1 year'
    and not coalesce(v.is_deleted,false) and nullif(trim(v.voucher_number),'') is not null
    and (v.voucher_type in (select name from masters)
      or lower(trim(v.voucher_type)) in ('sales','sale','sales invoice','tax invoice','retail invoice'))
), current_sales as (
  select * from posted cross join bounds where d>=start_date
), prior as (
  -- Carry the user's type into April. A previous year's counter is never a reservation.
  select distinct k,s from posted p cross join bounds where d<start_date
    and not exists(select from current_sales c where c.k=p.k and c.s=p.s)
), queued as (
  select coalesce(nullif(j->>'voucher_type_name',''),nullif(j->>'voucher_type',''),'Sales') as k,
    coalesce(nullif(trim(j->>'voucher_number_series'),''),'Default') as s,
    trim(coalesce(j->>'voucher_number',j->>'invoiceNumber')) as n,
    case when j->>'syncora_series'='1' and t.status='synced' then trim(t.tally_voucher_number) end as confirmed
  from public.pending_transactions t cross join bounds b
    cross join lateral (select t.voucher_data as j) q
  where t.company_id=p_company and lower(t.transaction_type)='sales'
    and coalesce(t.status,'') not in ('cancelled','deleted')
    -- Do not turn the old clock-based Create Invoice placeholder into a series.
    and not (coalesce(j->>'syncora_series','')<>'1' and coalesce(j->>'invoiceNumber','') ~ '^INV-[0-9]{6}$')
    and left(coalesce(j->>'voucher_date',j->>'date'),10) between to_char(b.start_date,'YYYY-MM-DD')
      and to_char(b.start_date+interval '1 year - 1 day','YYYY-MM-DD')
), records as (
  select k,s,n,matched from current_sales
  union all select k,s,n,null from queued where n<>'' and n !~* '^MOBILE-'
    and (k in (select name from masters) or lower(k) in ('sales','sale','sales invoice','tax invoice','retail invoice'))
  union all select k,s,confirmed,null from queued where confirmed ~ '[0-9]$'
  union all select k,s,'',null from prior
), parsed as (
  select k,s,matched,regexp_replace(n,'[0-9]+$','') as base,
    substring(n from '[0-9]+$') as digits from records
), grouped as (
  select k,s,base,max(matched) as last_sale,max(digits::numeric) as highest,max(length(digits)) as width
  from parsed where digits is not null and length(digits)<=20 group by k,s,base
), choices as (
  select k,s,base,base||lpad((highest+1)::text,greatest(width,length((highest+1)::text)),'0') as suggestion,last_sale
  from grouped
  union all
  select distinct k,s,'',null::text,null::date from records r where not exists
    (select from grouped g where g.k=r.k and g.s=r.s)
  union all
  select name,'Default','',null,null from masters where not exists(select from records where k=name)
)
select k,s,base,suggestion,last_sale,method from choices left join masters on name=k
order by k,s,base
$$;

-- Only the new Create Invoice action uses this RPC. Other producers and the
-- existing approval, permission and subscription policies are unchanged.
create function public.queue_series_invoice(p_company text, p_invoice jsonb)
returns text language plpgsql volatile security invoker set search_path='' as $$
declare
  d date := (p_invoice->>'voucher_date')::date;
  fy date := make_date(extract(year from d - interval '3 months')::int,4,1);
  n text := trim(p_invoice->>'voucher_number');
  k text := p_invoice->>'voucher_type_name';
  selected_series text := p_invoice->>'voucher_number_series';
  row_id text;
  options_exist boolean := false;
  choice_found boolean := false;
  opt record;
  auto_number boolean := false;
begin
  if auth.uid() is null or not coalesce(public.user_has_company_permission(p_company,'Vouchers','View',auth.uid()),false)
     or not coalesce(public.user_has_company_permission(p_company,'Vouchers','Create',auth.uid()),false)
  then raise insufficient_privilege; end if;
  if d is null or n is null or n !~ '^[A-Za-z0-9/-]{1,16}$' or k is null or selected_series is null
    then raise invalid_parameter_value using message='Invalid invoice number or series'; end if;
  perform pg_advisory_xact_lock(7841,hashtext(p_company));
  for opt in select * from public.invoice_series_options(p_company,d,null) loop
    options_exist := true;
    if opt.kind=k and opt.series=selected_series and (opt.next_number is null or
        (regexp_replace(n,'[0-9]+$','')=opt.prefix and n ~ '[0-9]$')) then
      choice_found := true;
      auto_number := coalesce(lower(trim(opt.numbering)) in ('automatic','auto'),false);
    end if;
  end loop;
  if not choice_found and (options_exist or k<>'Sales' or selected_series<>'Default')
    then raise invalid_parameter_value using message='Review invoice series'; end if;

  if exists(select from public.vouchers v where company_id=p_company and voucher_date>=fy
        and voucher_date<fy+interval '1 year' and lower(trim(v.voucher_number))=lower(n)
        and (v.voucher_type=k or lower(v.voucher_type) in ('sales','sale','tax invoice','retail invoice','sales invoice')
          or v.voucher_type in (select name from public.voucher_types where company_id=p_company and lower(parent)='sales')))
    or exists(select from public.pending_transactions t where t.company_id=p_company
        and lower(t.transaction_type)='sales' and coalesce(t.status,'') not in ('cancelled','deleted')
        and left(coalesce(t.voucher_data->>'voucher_date',t.voucher_data->>'date'),10)
          between to_char(fy,'YYYY-MM-DD') and to_char(fy+interval '1 year - 1 day','YYYY-MM-DD')
        and (lower(trim(coalesce(t.voucher_data->>'voucher_number',t.voucher_data->>'invoiceNumber')))=lower(n)
          or (t.voucher_data->>'syncora_series'='1' and lower(t.tally_voucher_number)=lower(n))))
    then raise unique_violation using message='Invoice number already used'; end if;

  insert into public.pending_transactions(company_id,transaction_type,voucher_data,status,created_by,created_at)
    values(p_company,'Sales',p_invoice || jsonb_build_object('voucher_type',k,'voucher_number',n,
      'invoiceNumber',n,'syncora_series','1','tally_auto_number',auto_number,'voucher_date',d),'pending',auth.uid()::text,now())
    returning id into row_id;
  return row_id;
end $$;
revoke all on function public.invoice_series_options(text,date,text),public.queue_series_invoice(text,jsonb) from public,anon;
grant execute on function public.invoice_series_options(text,date,text),public.queue_series_invoice(text,jsonb) to authenticated;
