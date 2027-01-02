-- Run against both databases at the same cutoff. Compare by category.
-- Returns counts and comparison digests, never function bodies or customer rows.
-- Identical results do not prove correct runtime access or identical data.
begin transaction read only;
set local search_path to "$user",public,extensions;
set local time zone 'UTC';
with s as (select oid,nspname n from pg_namespace where nspname in ('public','auth','storage','syncora_private','supabase_migrations')),
c as (select c.*,n from pg_class c join s on s.oid=c.relnamespace where relkind in ('r','p','v','m','S')),
p as (select p.*,n from pg_proc p join s on s.oid=p.pronamespace where prokind='f' and not exists(select from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')),
items as (
select 'function.'||n k,pg_get_functiondef(oid) v from p
union all select 'fn_acl',concat_ws('|',n,proname,oidvectortypes(proargtypes),pg_get_userbyid(proowner),a.grantee::regrole,a.privilege_type,a.is_grantable) from p cross join lateral aclexplode(coalesce(proacl,acldefault('f',proowner))) a
union all select 'relations',concat_ws('|',n,relname,relkind,relrowsecurity,relforcerowsecurity,pg_get_userbyid(relowner),relreplident) from c
union all select 'table_acl',concat_ws('|',n,relname,a.grantee::regrole,a.privilege_type,a.is_grantable) from c cross join lateral aclexplode(coalesce(relacl,acldefault(case when relkind='S' then 's'::"char" else 'r'::"char" end,relowner))) a
union all select 'columns',concat_ws('|',n,relname,attname,format_type(atttypid,atttypmod),attnotnull,attgenerated,attidentity,pg_get_expr(adbin,adrelid)) from c join pg_attribute a on a.attrelid=c.oid left join pg_attrdef on adrelid=c.oid and adnum=attnum where attnum>0 and not attisdropped
union all select 'policies',concat_ws('|',schemaname,tablename,policyname,permissive,roles,cmd,qual,with_check) from pg_policies join s on n=schemaname
union all select 'triggers',concat_ws('|',tgenabled,pg_get_triggerdef(t.oid)) from pg_trigger t join c on c.oid=t.tgrelid where not tgisinternal
union all select 'constraints',concat_ws('|',n,relname,conname,pg_get_constraintdef(b.oid)) from pg_constraint b join c on c.oid=b.conrelid
union all select 'indexes',indexdef from pg_indexes join s on n=schemaname
union all select 'views',concat_ws('|',n,relname,pg_get_viewdef(oid)) from c where relkind in ('v','m')
union all select 'defaults',concat_ws('|',pg_get_userbyid(defaclrole),defaclnamespace::regnamespace,defaclobjtype,a.grantee::regrole,a.privilege_type,a.is_grantable) from pg_default_acl cross join lateral aclexplode(defaclacl) a where defaclnamespace in (select oid from s)
union all select 'schema_acl',concat_ws('|',nspname,pg_get_userbyid(nspowner),a.grantee::regrole,a.privilege_type,a.is_grantable) from pg_namespace cross join lateral aclexplode(coalesce(nspacl,acldefault('n',nspowner))) a where oid in (select oid from s)
) select k,count(*) cnt,md5(string_agg(md5(v),'' order by md5(v) collate "C")) sig from items group by k order by k;
select a.rolname member,b.rolname granted,m.inherit_option,m.set_option from pg_auth_members m join pg_roles a on a.oid=m.member join pg_roles b on b.oid=m.roleid where a.rolname in ('authenticator','supabase_storage_admin','supabase_auth_admin','anon','authenticated','service_role') order by 1,2;
select pubname,schemaname,tablename from pg_publication_tables where pubname='supabase_realtime' order by 2,3;
select extname,extversion from pg_extension order by 1;
rollback;
