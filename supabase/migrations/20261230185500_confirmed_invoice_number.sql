do $patch$
declare f regprocedure; def text; src text; dst text;
begin
 foreach f in array array['public.invoice_series_options(text,date,text)'::regprocedure,'public.queue_series_invoice(text,jsonb)'::regprocedure,'public.validate_queued_sale_series()'::regprocedure] loop
   def := pg_get_functiondef(f);
   if f='public.invoice_series_options(text,date,text)'::regprocedure then
     src := $a$from queued where n<>''$a$;
     dst := $a$from queued where coalesce(confirmed,'') !~ '[0-9]' and n<>''$a$;
   else
     src := $a$lower(trim(coalesce(t.voucher_data->>'voucher_number',t.voucher_data->>'invoiceNumber')))=lower(n)
          or (t.voucher_data->>'syncora_series'='1' and lower(t.tally_voucher_number)=lower(n))$a$;
     dst := $a$lower(trim(coalesce(
            case when t.status='synced' and t.voucher_data->>'syncora_series'='1'
              and t.tally_voucher_number ~ '[0-9]' then t.tally_voucher_number end,
            t.voucher_data->>'voucher_number',t.voucher_data->>'invoiceNumber')))=lower(n)$a$;
   end if;
   if strpos(def,dst)>0 then continue; end if;
   if strpos(def,src)=0 then raise exception 'Unexpected definition %',f; end if;
   execute replace(def,src,dst);
 end loop;
end $patch$;
