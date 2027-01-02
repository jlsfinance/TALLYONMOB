-- Match only the acknowledged edit for this exact Tally revision.
create index if not exists pending_verified_voucher_edit on public.pending_transactions
 ((company_id::text), (voucher_data->>'tally_guid'), (voucher_data->>'syncora_saved_alter_id'))
 where transaction_type='VOUCHER_EDIT' and status='synced';

create or replace function public.syncora_preserve_edit_fields()
returns trigger language plpgsql set search_path = '' as $$
declare
  payload jsonb;
  k text;
  extras jsonb := '{}';
  detail jsonb := coalesce(new.tally_invoice_details, '{}');
  prices jsonb;
begin
  if new.guid is null or new.alter_id is null or new.is_deleted then return new; end if;
  select p.voucher_data into payload from public.pending_transactions p
    where p.company_id::text=new.company_id::text and p.transaction_type='VOUCHER_EDIT' and p.status='synced'
      and p.voucher_data->>'tally_guid'=new.guid::text
      and p.voucher_data->>'syncora_saved_alter_id'=new.alter_id::text
      and p.voucher_data->>'tally_master_id'=new.master_id::text
    order by p.synced_at desc nulls last, p.id desc limit 1;
  if payload is null then return new; end if;

  payload := coalesce(payload->'syncora_display','{}'::jsonb) || payload;
  -- Keep the original Tally value distinguishable from supplementary web fields.
  foreach k in array array['reference_date','buyers_order_number','lut_expiry_date',
      'delivery_note_date','gst_nature_of_return','terms_of_delivery'] loop
    if jsonb_typeof(payload->k)='string' and trim(payload->>k)<>'' and
       (nullif(detail->>k,'') is null or k in ('reference_date','terms_of_delivery'))
       and (detail->>k) is distinct from (payload->>k) then
      extras := extras || jsonb_build_object(k,detail->k);
      detail := detail || jsonb_build_object(k,payload->k);
    end if;
  end loop;
  if extras <> '{}' then detail := detail || jsonb_build_object('tally_original_fields',extras); end if;
  if jsonb_typeof(payload->'inventory_entries')='array' then
    select jsonb_object_agg((n-1)::text,jsonb_build_object('name',line->>'stock_item_name',
      'quantity',line->'quantity','rate',line->'rate','amount',line->'amount',
      'discount_type',line->'discount_type','discount_value',line->'discount_value',
      'mrp_discount_type',line->'mrp_discount_type','mrp_discount_value',line->'mrp_discount_value'))
    into prices from jsonb_array_elements(payload->'inventory_entries') with ordinality as lines(line,n)
    where line->>'discount_type'='AMOUNT' or line ? 'mrp_discount_value';
    if prices is not null then detail := detail || jsonb_build_object('syncora_prices',prices); end if;
  end if;
  new.tally_invoice_details := detail;
  return new;
end $$;

drop trigger if exists syncora_edit_fields on public.vouchers;
create trigger syncora_edit_fields before insert or update of tally_invoice_details on public.vouchers
 for each row execute function public.syncora_preserve_edit_fields();

-- Only restore children that this cascade hid. Independently deleted lines stay deleted.
alter table public.voucher_stock_entries add column if not exists hidden_by_voucher boolean not null default false;
alter table public.voucher_ledger_entries add column if not exists hidden_by_voucher boolean not null default false;
create or replace function public.syncora_child_visibility()
returns trigger language plpgsql set search_path = '' as $$
declare gone boolean; price jsonb; idx text;
begin
  if tg_table_name='voucher_stock_entries' then idx := new.raw_data->>'line_index'; end if;
  select v.is_deleted, v.tally_invoice_details->'syncora_prices'->idx
    into gone,price from public.vouchers v where v.id=new.voucher_id and v.company_id=new.company_id for share;
  if gone and new.is_deleted is not true then
    new.is_deleted := true;
    new.hidden_by_voucher := true;
  end if;
  if tg_table_name='voucher_stock_entries' and price is not null then
    if price->>'name'=new.stock_item_name and price->'quantity'=to_jsonb(abs(new.quantity))
       and price->'rate'=to_jsonb(abs(new.rate)) and price->'amount'=to_jsonb(abs(new.amount)) then
      new.raw_data := coalesce(new.raw_data,'{}') || jsonb_strip_nulls(price - array['name','quantity','rate','amount']);
    end if;
  end if;
  return new;
end $$;
drop trigger if exists syncora_child_visibility on public.voucher_stock_entries;
create trigger syncora_child_visibility before insert or update of voucher_id,company_id,raw_data,is_deleted
 on public.voucher_stock_entries for each row execute function public.syncora_child_visibility();
drop trigger if exists syncora_child_visibility on public.voucher_ledger_entries;
create trigger syncora_child_visibility before insert or update of voucher_id,company_id,is_deleted
 on public.voucher_ledger_entries for each row execute function public.syncora_child_visibility();

create or replace function public.syncora_cascade_voucher_visibility()
returns trigger language plpgsql set search_path = '' as $$
declare gone boolean := new.is_deleted is true;
begin
  update public.voucher_stock_entries set is_deleted=gone, hidden_by_voucher=gone
    where company_id=new.company_id and voucher_id=new.id and
      ((gone and is_deleted is not true) or (not gone and hidden_by_voucher));
  update public.voucher_ledger_entries set is_deleted=gone, hidden_by_voucher=gone
    where company_id=new.company_id and voucher_id=new.id and
      ((gone and is_deleted is not true) or (not gone and hidden_by_voucher));
  return new;
end $$;
drop trigger if exists syncora_cascade_voucher_visibility on public.vouchers;
create trigger syncora_cascade_voucher_visibility after update of is_deleted on public.vouchers
 for each row when (old.is_deleted is distinct from new.is_deleted)
 execute function public.syncora_cascade_voucher_visibility();

update public.voucher_stock_entries e set is_deleted=true,hidden_by_voucher=true
 from public.vouchers v where v.company_id=e.company_id and v.id=e.voucher_id and v.is_deleted and e.is_deleted is not true;
update public.voucher_ledger_entries e set is_deleted=true,hidden_by_voucher=true
 from public.vouchers v where v.company_id=e.company_id and v.id=e.voucher_id and v.is_deleted and e.is_deleted is not true;
