#!/usr/bin/env bash
# Run on the Oracle staging VM only. All database writes stay in temporary RAM.
set -euo pipefail
[[ $(hostname) == free-arm-server && ${1:-} =~ ^[0-9]+$ ]] || exit 2
cd ~/oracle-isolated-"${1}" || exit 2
{
  sudo docker exec supabase-db sh -c 'export PGPASSWORD="$POSTGRES_PASSWORD"; exec pg_dump -h 127.0.0.1 -U supabase_admin -d postgres --schema-only -Fc -n auth -n public -n storage -n syncora_private' 2>/dev/null | base64 -w0 || exit 1
  echo
  gpg --batch --pinentry-mode loopback --passphrase-file ~/oracle-db-vault/key --decrypt snapshot.dump.gpg 2>/dev/null
} | sudo docker run --pull=never --rm -i --network none --cpus=1 --memory=2g --pids-limit 120 --user postgres --tmpfs /qa:rw,mode=1777,size=1400m --entrypoint /bin/bash supabase/postgres:17.6.1.085 -c "$(cat <<'QA_SCRIPT'
set -euo pipefail
cd /qa
trap 'echo "stage failed $LINENO"' ERR
export PATH=/usr/lib/postgresql/17/bin:$PATH PGHOST=/qa PGDATA=/qa/db PGUSER=postgres PGDATABASE=postgres
IFS= read -r enc; printf %s "$enc" | base64 -d > stage.dump; unset enc; cat > db.dump
test -s stage.dump || { echo no-schema;exit 1; };pg_restore -l stage.dump > toc
initdb --no-locale -E UTF8 --auth-local=trust --auth-host=reject >init
pg_ctl -l /qa/server.log -o "-k /qa -c listen_addresses= -c shared_buffers=32MB" start >/dev/null
psql -Xq -v ON_ERROR_STOP=1 <<'SQL'
create schema extensions;
create extension pgcrypto schema extensions;
create extension "uuid-ossp" schema extensions;
create extension vector schema public;
do $$ declare r text; begin foreach r in array array['anon','authenticated','service_role','supabase_admin','supabase_auth_admin','supabase_storage_admin','dashboard_user','authenticator','supabase_read_only_user','supabase_functions_admin','supabase_realtime_admin','pgbouncer','supabase_replication_admin','supabase_etl_admin'] loop execute format('create role %I nologin',r); end loop; end $$;
SQL
echo isolated
sed -i '/ SCHEMA - public /d' toc
pg_restore -l db.dump | grep ' supabase_migrations ' > mtoc; pg_restore -L mtoc --schema-only --no-owner --no-privileges -d postgres --exit-on-error db.dump >migrations 2>&1 || { echo migration-schema-failed; exit 1; }
for section in pre-data data post-data; do
 file=stage.dump; opt="-L toc"; if [ "$section" = data ];then file=db.dump; opt="--no-privileges";fi
 if ! pg_restore $opt -d postgres --no-owner --section=$section "$file" >log 2>&1; then
   echo "$section issues"
   exit 1
 else echo "$section passed"; fi
done
pg_restore --data-only -f - db.dump | awk '/^COPY / {t=$2; n=0; next} /^\\\.$/ && t {print t,n;t="";next} t {n++}' | sort > expected
grep -Eq '^public.vouchers [1-9]' expected
grep -Eq '^auth.users [1-9]' expected
grep -Eq '^storage.objects [1-9]' expected
awk '{if ($1 !~ /^[a-zA-Z0-9_]+\.[a-zA-Z0-9_]+$/) exit 1;print "select " chr $1 chr ",count(*) from " $1 ";"}' chr="'" expected > counts
psql -XqAt -F ' ' -v ON_ERROR_STOP=1 -f counts | sort > actual
cmp -s expected actual
echo "matched $(wc -l <actual) tables"
if psql -Xq -v ON_ERROR_STOP=1 >testlog 2>&1 <<'QA'
begin;
do $$
declare ids uuid[]:=array[gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid(),gen_random_uuid()]; c text:=gen_random_uuid()::text; r text[]:=array['owner','admin','accountant','viewer','outsider']; i int;
begin
perform set_config('request.jwt.claims','{"role":"service_role"}',true);
insert into auth.users(id,email,created_at,updated_at) select x,x::text||'@example.invalid',now(),now() from unnest(ids) x;
insert into public.companies(id,name,owner_id,created_at,updated_at) values(c,'QA',ids[1],now(),now());
for i in 1..4 loop
insert into public.company_users(company_id,user_id,role,status,can_sync,is_default) values(c,ids[i],r[i],'active',i<3,i=1);
end loop;
for i in 1..5 loop
perform set_config('request.jwt.claims',json_build_object('sub',ids[i],'role','authenticated')::text,true);
execute 'set local role authenticated';
if (exists(select from public.companies where id=c)) is distinct from (i<5) then raise exception 'visible-%',i;end if;
if public.user_has_company_permission(c,'Vouchers','View',ids[i]) is distinct from (i<5) then raise exception 'view-%',i;end if;
if public.user_has_company_permission(c,'Vouchers','Edit',ids[i]) is distinct from (i<4) then raise exception 'edit-%',i;end if;
if public.user_has_company_permission(c,'Vouchers','Delete',ids[i]) is distinct from (i<3) then raise exception 'delete-%',i;end if;
execute 'reset role';
end loop;
end $$;
rollback;
QA
then echo roles-passed;else echo roles-fail;grep -Eo '(visible|view|edit|delete)-[1-5]|permission denied|duplicate key|violates check constraint|does not exist' testlog | head;exit 1;fi
pg_ctl -m fast stop >/dev/null
QA_SCRIPT
)" 2>/dev/null && echo success || { echo failed; exit 1; }
