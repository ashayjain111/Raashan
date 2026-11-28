begin;
create table public.raashan_market (
  id smallint primary key check (id=1),
  version bigint not null default 0,
  data jsonb check (data is null or jsonb_typeof(data)='object')
);
alter table public.raashan_market enable row level security;
revoke all on public.raashan_market from public, anon, authenticated, service_role;
grant select, update on public.raashan_market to service_role;
insert into public.raashan_market(id) values (1);
commit;
