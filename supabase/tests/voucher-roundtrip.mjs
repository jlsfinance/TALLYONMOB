import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const run=s=>db.exec(s);
const get=async s=>(await db.query(s)).rows[0];
await run(`create table pending_transactions(id int,company_id text,voucher_data jsonb,transaction_type text,status text,synced_at timestamptz);
create table vouchers(id int primary key,company_id int, guid text,master_id int,alter_id int,tally_invoice_details jsonb,is_deleted boolean default false);
create table voucher_stock_entries(voucher_id int,company_id int,stock_item_name text,quantity numeric,rate numeric,amount numeric,raw_data jsonb,is_deleted boolean default false);
create table voucher_ledger_entries(voucher_id int,company_id int,is_deleted boolean default false);
insert into vouchers values(101,1,'gone',101,42,'{}',true);
insert into voucher_ledger_entries values (101,1,false),(101,2,false),(101,1,true);
insert into pending_transactions select i,'1',jsonb_build_object('tally_guid','v'||i,'tally_master_id',i,'syncora_saved_alter_id',10,
'reference_date','2026-12-30','delivery_note_date','2026-12-31','buyers_order_number','PO757',
'lut_expiry_date','2027-03-30','gst_nature_of_return','01-Sales Return',
'inventory_entries','[{"stock_item_name":"QA","quantity":5,"rate":189.66,"amount":948.30,"mrp_discount_type":"PERCENTAGE","mrp_discount_value":13},{"stock_item_name":"QA2","quantity":4,"rate":167,"amount":665,"discount_type":"AMOUNT","discount_value":3}]'::jsonb),'VOUCHER_EDIT','synced',now() from generate_series(1,100) i;`);
const migration=fs.readFileSync(new URL('../migrations/20270102121000_voucher_roundtrip.sql',import.meta.url),'utf8');
await run(migration);await run(migration);
await run(`insert into vouchers select i,1,'v'||i,i,10,'{"reference_date":"2027-01-01"}'::jsonb,false from generate_series(1,100) i;
insert into voucher_stock_entries select i,1,'QA',5,189.66,948.30,'{"line_index":"0"}'::jsonb,false from generate_series(1,100) i;
insert into voucher_stock_entries select i,1,'QA2',4,167,665,'{"line_index":"1"}'::jsonb,false from generate_series(1,100) i;
insert into voucher_ledger_entries select i,1,false from generate_series(1,100) i;`);
const count=async(table,p,n)=>assert.equal((await get('select count(*)::int n from '+table+' where '+p)).n,n,p);
await count('vouchers',`tally_invoice_details @> '{"reference_date":"2026-12-30","tally_original_fields":{"reference_date":"2027-01-01"},"delivery_note_date":"2026-12-31","buyers_order_number":"PO757","lut_expiry_date":"2027-03-30","gst_nature_of_return":"01-Sales Return"}'`,100);
await count('voucher_stock_entries',"raw_data->>'mrp_discount_value'='13'",100);
await count('voucher_stock_entries',"raw_data->>'discount_value'='3'",100);
await run("update vouchers set is_deleted=true;insert into voucher_ledger_entries(voucher_id,company_id) values(1,1)");
await count('voucher_stock_entries','is_deleted',200);
await count('voucher_ledger_entries','is_deleted and company_id=1',103);
await count('voucher_ledger_entries','is_deleted and company_id=2',0);
await run("update vouchers set is_deleted=false;update vouchers set alter_id=11,tally_invoice_details='{}'");
await count('voucher_ledger_entries','is_deleted',1);
await count('voucher_stock_entries','is_deleted',0);
await count('vouchers',"tally_invoice_details ? 'reference_date'",0);
await run("insert into vouchers values(110,2,'v1',1,10,'{}',false);insert into voucher_stock_entries(voucher_id,company_id,stock_item_name,quantity,rate,amount,raw_data) values (110,2,'QA',5,189.66,948.30,'{\"line_index\":\"0\"}')");
await count('vouchers',"company_id=2 and tally_invoice_details ? 'reference_date'",0);
await count('voucher_stock_entries',"company_id=2 and raw_data ? 'mrp_discount_value'",0);
console.log('PASS 100 revisions, 200 stock rows, ledger isolation, late insert, backfill, restore, stale version');
await db.close()
