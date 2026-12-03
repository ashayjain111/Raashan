begin;
create or replace function public.raashan_verified_gmail_signup(event jsonb)
returns jsonb
language sql
stable
set search_path = ''
as $$
  select case
    when lower(event #>> '{user,email}') ~ '^[a-z0-9._+-]+@gmail[.]com$'
      and coalesce(event #>> '{user,app_metadata,provider}', event #>> '{user,raw_app_meta_data,provider}') in ('google','email')
    then '{}'::jsonb
    else '{"error":{"http_code":403,"message":"Sign up with a verified Gmail account or use Continue with Google."}}'::jsonb
  end;
$$;
revoke execute on function public.raashan_verified_gmail_signup(jsonb) from public, anon, authenticated;
grant execute on function public.raashan_verified_gmail_signup(jsonb) to supabase_auth_admin;
commit;
