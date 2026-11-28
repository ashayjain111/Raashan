begin;
do $$
begin
  if not (select relrowsecurity from pg_class where oid='public.raashan_market'::regclass) then
    raise exception 'RLS is disabled';
  end if;
  if has_table_privilege('anon','public.raashan_market','SELECT,INSERT,UPDATE,DELETE')
     or has_table_privilege('authenticated','public.raashan_market','SELECT,INSERT,UPDATE,DELETE') then
    raise exception 'Client role has direct market access';
  end if;
end
$$;
set local role authenticated;
do $$
begin
  begin
    perform data from public.raashan_market;
    raise exception 'Authenticated read unexpectedly allowed';
  exception when insufficient_privilege then null;
  end;
  begin
    update public.raashan_market set data='{}' where id=1;
    raise exception 'Authenticated write unexpectedly allowed';
  exception when insufficient_privilege then null;
  end;
end
$$;
rollback;
