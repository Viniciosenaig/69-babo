-- Upgrade an existing Woovi Beta only. Fresh installs use supabase-beta-woovi.sql.
do $$begin
 if to_regclass('public.babo_recharge_orders') is not null
    or to_regprocedure('public.beta_woovi_order(uuid)') is null
    or not exists(select 1 from beta_internal.woovi_release where singleton and not enabled)
 then raise exception 'requires paused Woovi Beta'; end if;
end$$;
create or replace function public.beta_woovi_order(p_order uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare o beta_internal.woovi_orders;
begin
 select * into o from beta_internal.woovi_orders where id=p_order;
 if not found then return null; end if;
 -- A known order must remain retryable while the Beta is paused.
 -- An RPC error maps to 503, never to a successful ignored webhook.
 if not exists(select 1 from beta_internal.woovi_release where singleton and enabled)
    or beta_internal.recharge_lab_eligible(o.buyer) is not true
 then raise exception 'beta order unavailable'; end if;
 return jsonb_build_object('id',o.id,'coins',o.coins,'amount',o.amount,'provider','woovi-sandbox','transactionId',o.transaction_id);
end$$;
revoke all on function public.beta_woovi_order(uuid) from public,anon,authenticated;
grant execute on function public.beta_woovi_order(uuid) to service_role;
