// Local disposable database. No application credentials or requests.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const {PGlite}=await import(process.env.PGLITE_MODULE || '@electric-sql/pglite');
const pg=new PGlite();
const owner='00000000-0000-4000-8000-000000000001';
const admin='00000000-0000-4000-8000-000000000002';
const member='00000000-0000-4000-8000-000000000003';
const a='00000000-0000-4000-8000-000000000004';
const b='00000000-0000-4000-8000-000000000005';
const rows=async sql=>(await pg.query(sql)).rows;
try {
await pg.exec(`
 create role authenticated; create role anon; create schema auth;
 create table auth.users(id uuid primary key);
 insert into auth.users values ('${owner}'),('${admin}'),('${member}');
 create function auth.uid() returns uuid language sql as $$select current_setting('test.uid')::uuid$$;
 create function is_platform_admin(uuid) returns boolean language sql as $$select $1='${admin}'::uuid$$;
 create function has_subscription_access() returns boolean language sql as $$select current_setting('test.active')::boolean$$;
 create function sync_user_can_access_company(text) returns boolean language sql as $$select $1='${a}' or auth.uid()='${owner}'$$;
 grant usage on schema auth to authenticated;
 create table companies(id text primary key,owner_id uuid);
 insert into companies values ('${a}','${owner}'),('${b}','${owner}');
 create table vouchers(company_id uuid);
 insert into vouchers values ('${a}'),('${b}');`);
for(const file of ['20261228182000_invoice_field_preferences','20261228182100_company_delete_permissions'])
    await pg.exec(readFileSync('../supabase/migrations/'+file+'.sql','utf8'));
await pg.exec(`set role authenticated;set test.uid='${member}';set test.active='true'`);
const save=(id,company)=>rows(`insert into invoice_field_preferences values ('${id}','${company}','{hsn}') on conflict(user_id,company_id) do update set hidden='{gst_rate}' returning hidden`);
await save(member,a);
assert.deepEqual((await save(member,a))[0].hidden,['gst_rate']);
await assert.rejects(save(owner,a),/row-level security/);
await assert.rejects(save(member,b),/row-level security/);
const remove=id=>rows(`select delete_company_data('${id}') as ok`);
await assert.rejects(remove(a),/owner/);
await pg.exec(`set test.uid='${admin}';set test.active='false'`);
assert.equal((await rows('select * from invoice_field_preferences')).length,0);
await assert.rejects(remove(a),/owner/);
await pg.exec("set test.active='true'");
assert.equal((await remove(a))[0].ok,true);
assert.equal((await remove(a))[0].ok,false);
await pg.exec('reset role');
assert.deepEqual(await rows('select * from vouchers'),[{company_id:b}]);
assert.equal((await rows('select * from invoice_field_preferences')).length,0);
await pg.exec(`set role authenticated;set test.uid='${owner}'`);
assert.equal((await remove(b))[0].ok,true);
console.log('PASS preference isolation, member and inactive admin denied, admin and owner delete, company isolation');
} finally {await pg.close()}
