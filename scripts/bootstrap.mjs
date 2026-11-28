import {initialState,roles} from '../lib/market.mjs';

const emails=process.argv.slice(2).map(email=>email.toLowerCase());
if(emails.length!==roles.length||new Set(emails).size!==roles.length||emails.some(email=>!/^[\w.+-]+@[\w.-]+\.[a-z]+$/i.test(email))){
  console.error('Usage: node scripts/bootstrap.mjs resident@example.com coordinator@example.com supplier@example.com admin@example.com');
  process.exit(1);
}
const values=roles.map((role,i)=>"('"+emails[i]+"', '"+role+"')").join(', ');
const seed=JSON.stringify(initialState());
process.stdout.write(`
begin;
do $$
declare
  roster jsonb;
begin
  select jsonb_agg(jsonb_build_object('id', u.id, 'role', v.role,
    'society', case when v.role in ('resident','coordinator') then 'gulmohar' end,
    'supplier', case when v.role in ('supplier','coordinator') then 'grainhouse' end))
  into roster
  from (values ${values}) as v(email,role)
  join auth.users u on lower(u.email)=v.email;
  if coalesce(jsonb_array_length(roster),0)<>4 then
    raise exception 'Create the four Auth users before bootstrapping';
  end if;
  update public.raashan_market
    set data=jsonb_set('${seed.replaceAll("'","''")}'::jsonb,'{members}',roster),
        version=version+1
    where id=1 and data is null;
  if not found then raise exception 'Market is already initialized'; end if;
end
$$;
commit;
`);
