-- Verify arithmetic and closed production state. No real gift, money or broadcast is created.
do $$
declare r text; net_a numeric; net_b numeric;
begin
 if babo_internal.official_live_net_coins(130,30) is distinct from 39::numeric
 or babo_internal.official_live_net_coins(1,30) is distinct from 0.30::numeric
 or babo_internal.official_live_net_coins(1.5,30) is not null
 or babo_internal.official_live_net_coins(-1,30) is not null
 or babo_internal.official_live_net_coins('NaN'::numeric,30) is not null
 or babo_internal.official_live_net_coins(10,101) is not null
 or babo_internal.official_live_net_summary(gen_random_uuid()) is not null
 or babo_internal.official_live_net_summary(null) is not null then raise exception 'unexpected net or summary'; end if;
 if not exists(select 1 from public.bab_finance_settings where id and platform_commission=70 and creator_share=30) then raise exception 'unexpected finance rule'; end if;
 foreach r in array array['anon','authenticated','service_role'] loop
  if has_table_privilege(r,'babo_internal.official_live_gift_allocations','SELECT')
  or has_table_privilege(r,'babo_internal.official_live_gift_allocations','INSERT')
  or has_table_privilege(r,'babo_internal.official_live_gift_release','UPDATE')
  or has_function_privilege(r,'babo_internal.official_live_net_summary(uuid)','EXECUTE')
  or has_function_privilege(r,'babo_internal.official_live_net_coins(numeric,numeric)','EXECUTE')
  then raise exception 'unexpected privilege %',r; end if;
 end loop;
 if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='babo_internal' and c.relname in ('official_live_gift_allocations','official_live_gift_release') and c.relrowsecurity and c.relforcerowsecurity)<>2 then raise exception 'RLS not forced'; end if;
 begin insert into babo_internal.official_live_gift_allocations default values; raise exception 'real attribution permitted'; exception when sqlstate '55000' then null; end;
 if exists(select 1 from babo_internal.official_live_gift_release where enabled) or exists(select 1 from babo_internal.official_live_gift_allocations) then raise exception 'unexpected release or allocations'; end if;
 -- Independent synthetic fixtures only: isolate a different LIVE; exclude reversed, disputed, and chat-linked gifts.
 with fixture(room,coins,share,reversed,disputed,chat) as (values
 ('a',100,30,false,false,false),('a',30,30,false,false,false),
 ('a',500,30,true,false,false),('a',300,30,false,true,false),('a',100,30,false,false,true),
 ('b',1000,30,false,false,false))
 select sum(babo_internal.official_live_net_coins(coins,share)) filter(where room='a' and not reversed and not disputed and not chat),
 sum(babo_internal.official_live_net_coins(coins,share)) filter(where room='b' and not reversed and not disputed and not chat) into net_a,net_b from fixture;
 if net_a is distinct from 39::numeric or net_b is distinct from 300::numeric then raise exception 'fixture attribution failed'; end if;
end $$;
select 'PASS' as live_net_hold,(select count(*) from babo_internal.official_live_gift_allocations) actual_allocations;
