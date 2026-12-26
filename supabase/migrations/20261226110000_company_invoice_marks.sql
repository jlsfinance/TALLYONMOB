-- One record per company. No image uploads, per-voucher blobs or public URLs.
create table public.company_invoice_marks (
  company_id text primary key references public.companies(id) on delete cascade,
  seal boolean not null default false,
  ink text not null default 'blue' check (ink in ('red','blue')),
  signed boolean not null default false,
  strokes jsonb not null default '[]' check (
    jsonb_typeof(strokes)='array' and octet_length(strokes::text)<=8192
    and (not signed or jsonb_array_length(strokes)>0)
  )
);
alter table public.company_invoice_marks enable row level security;
revoke all on public.company_invoice_marks from public, anon, authenticated;

-- No direct table access. Always resolve membership from the caller's JWT.
create function public.invoice_marks(p_company text, p_save jsonb default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
  member jsonb;
  manager boolean;
  profile jsonb;
begin
  if auth.uid() is null then raise insufficient_privilege; end if;
  member := public.get_user_company_membership(p_company,auth.uid());
  manager := coalesce((member->>'is_owner')::boolean,false) or
    (member->>'status'='active' and lower(member->>'role') in ('admin','company_admin','company admin','super_admin')
      and public.user_has_company_permission(p_company,'Billing','Manage',auth.uid()));
  if p_save is not null then
    if manager is not true then raise insufficient_privilege; end if;
    insert into public.company_invoice_marks(company_id,seal,ink,signed,strokes)
    values (p_company,(p_save->>'seal')::boolean,p_save->>'ink',(p_save->>'signed')::boolean,p_save->'strokes')
    on conflict(company_id) do update set seal=excluded.seal,ink=excluded.ink,
      signed=excluded.signed,strokes=excluded.strokes;
  end if;
  if manager is not true and not coalesce(
    member->>'status'='active' and member#>>'{permissions,Invoice Signature,Use}'='true'
    and public.user_has_company_permission(p_company,'Vouchers','View',auth.uid()),false)
    then return null; end if;
  select to_jsonb(m)-'company_id' into profile from public.company_invoice_marks m where company_id=p_company;
  if manager is not true and profile->>'signed'='false' then profile:=profile-'strokes'; end if;
  return jsonb_build_object('company',p_company,'manager',manager,'profile',profile);
end $$;
revoke all on function public.invoice_marks(text,jsonb) from public,anon;
grant execute on function public.invoice_marks(text,jsonb) to authenticated;
