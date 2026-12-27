alter table public.company_invoice_marks add column seal_options jsonb
  check (jsonb_typeof(seal_options)='object' and octet_length(seal_options::text)<=256
    and seal_options->>'style' in ('classic','royal','mono','banner')
    and seal_options->>'shape' in ('round','square','rectangle')
    and seal_options->>'color' in ('blue','red','purple','black')
    and (seal_options->>'size')::integer between 60 and 100
    and (seal_options->>'opacity')::integer between 30 and 100);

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
    insert into public.company_invoice_marks(company_id,seal,ink,signed,strokes,png_file,signature_size,signature_ink,seal_options)
    values (p_company,(p_save->>'seal')::boolean,p_save->>'ink',(p_save->>'signed')::boolean,p_save->'strokes',file_name,
      coalesce((p_save->>'signature_size')::smallint,100),coalesce((p_save->>'signature_ink')::smallint,100),p_save->'seal_options')
    on conflict(company_id) do update set seal=excluded.seal,ink=excluded.ink,
      signed=excluded.signed,strokes=excluded.strokes,png_file=excluded.png_file,
      signature_size=coalesce((p_save->>'signature_size')::smallint,company_invoice_marks.signature_size),
      signature_ink=coalesce((p_save->>'signature_ink')::smallint,company_invoice_marks.signature_ink),
      seal_options=coalesce(excluded.seal_options,company_invoice_marks.seal_options);
  end if;
  if manager is not true and not coalesce(
    member->>'status'='active' and member#>>'{permissions,Invoice Signature,Use}'='true'
    and public.user_has_company_permission(p_company,'Vouchers','View',auth.uid()),false)
    then return null; end if;
  select to_jsonb(m)-'company_id' into profile from public.company_invoice_marks m where company_id=p_company;
  if manager is not true and profile->>'signed'='false' then profile:=profile-'strokes'-'png_file'; end if;
  return jsonb_build_object('company',p_company,'manager',manager,'profile',profile);
end $function$;
