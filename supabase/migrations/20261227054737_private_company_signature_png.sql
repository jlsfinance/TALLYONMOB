-- Only the cropped PNG goes into Storage. Existing touch signatures stay in place.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('invoice-signatures','invoice-signatures',false,24576,array['image/png']);

alter table public.company_invoice_marks
  add column png_file text,
  drop constraint company_invoice_marks_check,
  add constraint company_invoice_marks_check check (
    jsonb_typeof(strokes)='array' and octet_length(strokes::text)<=8192 and
    case when png_file is null then not signed or jsonb_array_length(strokes)>0
         else png_file ~ '^[a-f0-9]{32}[.]png$' and strokes='[]'::jsonb end
  );

CREATE OR REPLACE FUNCTION public.invoice_marks(p_company text, p_save jsonb DEFAULT NULL::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  member jsonb;
  manager boolean;
  profile jsonb;
  file_name text := p_save->>'png_file';
  existing text;
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  member := public.get_user_company_membership(p_company,auth.uid());
  manager := coalesce((member->>'is_owner')::boolean,false) or
    (member->>'status'='active' and lower(member->>'role') in ('admin','company_admin','company admin','super_admin')
      and public.user_has_company_permission(p_company,'Billing','Manage',auth.uid()));
  if p_save is not null then
    if manager is not true then raise insufficient_privilege; end if;
    perform pg_advisory_xact_lock(hashtextextended('invoice-mark:' || p_company,0));
    select png_file into existing from public.company_invoice_marks where company_id=p_company;
    if existing is distinct from (p_save->>'previous_png') then
      raise exception 'Signature changed. Reload before saving.';
    end if;
    if file_name is not null then
      if p_company !~ '^[A-Za-z0-9_-]{1,120}$' or file_name !~ '^[a-f0-9]{32}[.]png$' then
        raise exception 'Invalid signature name';
      end if;
      perform 1 from storage.objects o where o.bucket_id='invoice-signatures'
        and o.name=p_company||'/'||file_name and o.metadata->>'mimetype'='image/png'
        and (file_name=existing or o.owner_id=auth.uid()::text) for share;
      if not found then raise exception 'Missing signature upload'; end if;
    end if;
    insert into public.company_invoice_marks(company_id,seal,ink,signed,strokes,png_file)
    values (p_company,(p_save->>'seal')::boolean,p_save->>'ink',(p_save->>'signed')::boolean,p_save->'strokes',file_name)
    on conflict(company_id) do update set seal=excluded.seal,ink=excluded.ink,
      signed=excluded.signed,strokes=excluded.strokes,png_file=excluded.png_file;
  end if;
  if manager is not true and not coalesce(
    member->>'status'='active' and member#>>'{permissions,Invoice Signature,Use}'='true'
    and public.user_has_company_permission(p_company,'Vouchers','View',auth.uid()),false)
    then return null; end if;
  select to_jsonb(m)-'company_id' into profile from public.company_invoice_marks m where company_id=p_company;
  if manager is not true and profile->>'signed'='false' then profile:=profile-'strokes'-'png_file'; end if;
  return jsonb_build_object('company',p_company,'manager',manager,'profile',profile);
end $function$;

-- The same membership and use checks govern files and settings.
create policy invoice_png_upload on storage.objects for insert to authenticated
with check (bucket_id='invoice-signatures' and name ~ '^[A-Za-z0-9_-]{1,120}/[a-f0-9]{32}[.]png$'
  and (public.invoice_marks(split_part(name,'/',1))->>'manager')::boolean is true);

create policy invoice_png_view on storage.objects for select to authenticated
using (bucket_id='invoice-signatures' and name ~ '^[A-Za-z0-9_-]{1,120}/[a-f0-9]{32}[.]png$'
  and ((public.invoice_marks(split_part(name,'/',1))->>'manager')::boolean is true
    or public.invoice_marks(split_part(name,'/',1))#>>'{profile,png_file}'=split_part(name,'/',2)));

-- Immutable uploads. Remove only superseded or uncommitted files.
create policy invoice_png_cleanup on storage.objects for delete to authenticated
using (bucket_id='invoice-signatures'
  and (public.invoice_marks(split_part(name,'/',1))->>'manager')::boolean is true
  and (public.invoice_marks(split_part(name,'/',1))#>>'{profile,png_file}') is distinct from split_part(name,'/',2));
