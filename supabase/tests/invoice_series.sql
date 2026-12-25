-- Disposable PostgreSQL ONLY. Run in an empty instance with psql -f.
create role authenticated;
create role anon;
create schema auth;
create function auth.uid() returns uuid language sql as $$ select '11111111-1111-4111-8111-111111111111'::uuid $$;
create function public.user_has_company_permission(text,text,text,uuid) returns boolean language sql as $$select $1='A'$$;
create table public.voucher_types(company_id text,name text,parent text,is_active boolean,numbering_method text,suffix text);
create table public.pending_transactions(id text default gen_random_uuid()::text, company_id text, transaction_type text,
    status text, voucher_data jsonb, created_at timestamptz, created_by text,tally_voucher_number text);
create table public.vouchers(company_id text,voucher_type text,voucher_number text,voucher_date date,
    party_name text,party_ledger_name text,is_deleted boolean,is_cancelled boolean,tally_invoice_details jsonb);
\ir ../migrations/20261224054611_invoice_series.sql
\ir ../migrations/20261224060947_invoice_master_sync.sql
insert into vouchers(company_id,voucher_type,voucher_number,voucher_date,party_name,is_cancelled) values
('A','TAX INVOICE','TX/0098','2026-04-01','Example',false),
('A','TAX INVOICE','TX/0099','2026-04-02','Example',true),
('B','TAX INVOICE','TX/9999','2026-04-02','Example',false),
('A','Purchase','TX/0888','2026-04-02','Example',false),
('A','RETAIL INVOICE','R/999','2026-05-02','Other',false);
insert into pending_transactions(company_id,transaction_type,status,voucher_data)
values('A','Sales','synced','{"invoiceNumber":"INV-111111","date":"2026-05-01"}');
do $$
declare
  p jsonb := '{"voucher_number":"TX/0100","voucher_date":"2026-05-10","voucher_type_name":"TAX INVOICE","voucher_number_series":"Default"}';
begin
  assert (select count(*)=2 from invoice_series_options('A','2026-05-10','Example'));
  assert (select next_number='TX/0100' and party_last='2026-04-01' from invoice_series_options('A','2026-05-10','Example') where kind='TAX INVOICE');
  assert (select next_number='R/1000' from invoice_series_options('A','2026-05-10') where kind='RETAIL INVOICE');
  assert (select count(next_number)=0 from invoice_series_options('A','2027-04-01'));
  assert not has_function_privilege('anon','queue_series_invoice(text,jsonb)','execute');
  begin perform queue_series_invoice('B',p); raise exception 'Unauthorized'; exception when insufficient_privilege then null; end;
  perform queue_series_invoice('A',p);
  assert (select next_number='TX/0101' from invoice_series_options('A','2026-05-10') where kind='TAX INVOICE');
  begin perform queue_series_invoice('A',p); raise exception 'Duplicate queued'; exception when unique_violation then null; end;
  begin perform queue_series_invoice('A',p||'{"voucher_number":"TX/0099"}'); raise exception 'Cancelled reused'; exception when unique_violation then null; end;
  begin perform queue_series_invoice('A',p||'{"voucher_number":"R/1000"}'); raise exception 'Wrong prefix'; exception when invalid_parameter_value then null; end;
  insert into voucher_types values('A','Distribution','Sales',true,'Automatic',null);
  perform queue_series_invoice('A',p||'{"voucher_type_name":"Distribution","voucher_number":"D-1"}');
  assert (select voucher_data->>'tally_auto_number'='true' from pending_transactions where voucher_data->>'voucher_number'='D-1');
  update pending_transactions set status='synced',tally_voucher_number='D-8' where voucher_data->>'voucher_number'='D-1';
  assert (select next_number='D-9' from invoice_series_options('A','2026-05-10') where kind='Distribution');
end $$;
insert into voucher_types values('A','Wholesale','Distribution',true,'Manual','/26-27'),('A','Supplier','Purchase',true,'Manual',null);
insert into vouchers(company_id,voucher_type,voucher_number,voucher_date,tally_invoice_details)
select 'A','Wholesale','WH/'||lpad(i::text,4,'0')||'/26-27','2026-06-01',
    jsonb_build_object('voucher_number_series','Branch '||i) from generate_series(1,25) i;
insert into vouchers(company_id,voucher_type,voucher_number,voucher_date) values
('A','Sales','S/009/26-27','2026-06-01'),('A','Supplier','P/003','2026-06-01'),('A','Sales','S/009-X','2026-06-01'),('A','Sales','S/004-Y','2026-06-01');
insert into pending_transactions(id,company_id,transaction_type,status,voucher_data)
values('master1','A','LEDGER_CREATE','pending','{}'),('master2','A','STOCK_ITEM_CREATE','failed','{}');
do $$
declare
  bill text;
  p jsonb := '{"voucher_number":"WH/0026/26-27","voucher_date":"2026-06-10","voucher_type_name":"Wholesale","voucher_number_series":"Branch 25","master_dependencies":["master1","master2"]}';
begin
  assert exists(select from invoice_series_options('A','2026-06-10') where next_number='S/010/26-27');
  assert (select count(*)=25 from invoice_series_options('A','2026-06-10') where kind='Wholesale');
  assert (select count(*)=0 from invoice_series_options('A','2026-06-10') where kind='Supplier');
  assert (select count(*)=2 from invoice_series_options('A','2026-06-10') where kind='Sales' and next_number in ('S/010-X','S/005-Y'));
  assert (select next_number='WH/0026/26-27' from invoice_series_options('A','2026-06-10') where kind='Wholesale' and series='Branch 25');
  begin perform queue_series_invoice('A',p||'{"master_dependencies":["unknown"]}'); raise exception 'Missing reference'; exception when foreign_key_violation then null; end;
  bill := queue_series_invoice('A',p);
  update pending_transactions set status='processing' where id=bill;
  assert not found;
  update pending_transactions set status='synced' where id='master1';
  update pending_transactions set status='processing' where id=bill;
  assert not found;
  update pending_transactions set status='synced' where id='master2';
  update pending_transactions set status='processing' where id=bill;
  assert found;
end $$;

-- Arbitrary Sales descendants, independent counters, and non-sales exclusions.
insert into voucher_types values
('A','Sales',null,true,'Automatic',null), ('A','B2B','Sales',true,'Automatic',null),
('A','B2C','Sales',true,'Manual',null), ('A','Showroom East','B2C',true,'Automatic',null),
('A','Inactive','Sales',false,'Manual',null),('B','Other company','Sales',true,'Manual',null);
insert into vouchers(company_id,voucher_type,voucher_number,voucher_date) values
('A','B2B','B2B/0099','2026-06-01'), ('A','B2C','POS-021','2026-06-01'),
('A','Showroom East','E/001','2026-06-01');
do $$
begin
  assert exists(select from invoice_series_options('A','2026-12-24') where kind='B2B' and next_number='B2B/0100');
  assert exists(select from invoice_series_options('A','2026-12-24') where kind='B2C' and next_number='POS-022');
  assert exists(select from invoice_series_options('A','2026-12-24') where kind='Showroom East' and next_number='E/002');
  assert not exists(select from invoice_series_options('A','2026-12-24') where kind in ('Other company','Inactive','Supplier'));
end $$;

\ir ../migrations/20261225111000_validate_queued_sale_series.sql
do $$
declare
  target text;
begin
  target:=queue_series_invoice('A','{"voucher_type_name":"RETAIL INVOICE","voucher_number":"R/1201","voucher_date":"2026-05-11","voucher_number_series":"Default"}');
  begin
    update pending_transactions set voucher_data=voucher_data||'{"voucher_type_name":"TAX INVOICE","voucher_number":"TX/0098"}'::jsonb where id=target;
    raise exception 'Duplicate accepted';
  exception when unique_violation then null; end;
  begin
    update pending_transactions set voucher_data=voucher_data||'{"voucher_type_name":"TAX INVOICE","voucher_number":"R/1201"}'::jsonb where id=target;
    raise exception 'Wrong prefix accepted';
  exception when invalid_parameter_value then null; end;
  update pending_transactions set voucher_data=voucher_data||'{"voucher_type_name":"TAX INVOICE","voucher_number":"TX/1201"}'::jsonb where id=target;
  assert exists(select from pending_transactions where id=target and transaction_type='Sales'
    and voucher_data->>'invoiceNumber'='TX/1201' and voucher_data->>'voucher_type'='TAX INVOICE');
  delete from pending_transactions where id=target;
end $$;
