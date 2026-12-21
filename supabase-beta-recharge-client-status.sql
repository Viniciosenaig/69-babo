-- Beta only. Read-only status binds every row to the caller's verified session;
-- never exposes a provider credential, payment identifier, or checkout URL.
do $$begin
 if to_regclass('beta_internal.recharge_lab_notifications') is null or to_regclass('public.babo_recharge_orders') is not null
 or (select enabled from beta_internal.recharge_lab_release where singleton) is distinct from false then raise exception 'Closed beta only';end if;
end$$;

create function beta_internal.recharge_client_status()
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare uid uuid:=(select auth.uid()); sid_text text:=auth.jwt()->>'session_id'; eligible boolean;
 gate boolean; pending jsonb; packages jsonb; history jsonb; totals jsonb;
begin
 if uid is null or (auth.jwt()->>'role') is distinct from 'authenticated'
 or sid_text is null or sid_text !~* '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$'
 then raise exception using errcode='42501',message='Session required';end if;
 if not beta_internal.beta_status() or not exists(select 1 from auth.sessions s where s.id=sid_text::uuid and s.user_id=uid and (s.not_after is null or s.not_after>now()))
 then raise exception using errcode='42501',message='Session required';end if;
 eligible:=beta_internal.recharge_lab_eligible(uid);
 select coalesce(enabled and collector_id is not null,false) into gate from beta_internal.recharge_lab_release where singleton;
 select coalesce(jsonb_agg(jsonb_build_object('coins',p.coins,'priceCents',p.price_cents,'firstPurchaseOnly',p.first_purchase_only,
 'available',not p.first_purchase_only or not exists(select 1 from beta_internal.recharge_lab_orders o where o.buyer_id=uid and o.status='approved'))
 order by p.coins),'[]'::jsonb) into packages from beta_internal.recharge_lab_packages p;
 select jsonb_build_object('orderId',o.id,'operationId',o.operation_id,'coins',o.coins,'priceCents',o.price_cents,
 'state',case
 when c.state is null or c.state='uncertain' then 'review'
 when exists(select 1 from beta_internal.recharge_lab_notifications n where n.order_id=o.id and n.outcome='review') then 'review'
 when exists(select 1 from beta_internal.recharge_lab_notifications n where n.order_id=o.id and n.status in ('pending','in_process','authorized')) then 'payment_pending'
 when exists(select 1 from beta_internal.recharge_lab_notifications n where n.order_id=o.id) then 'review'
 when c.state='ready' then 'ready'
 else 'in_progress' end)
 into pending from beta_internal.recharge_lab_orders o left join beta_internal.recharge_lab_checkouts c on c.order_id=o.id
 where o.buyer_id=uid and o.status='pending';
 select coalesce(jsonb_agg(row_data order by created_at desc),'[]'::jsonb) into history from (
  select o.created_at,jsonb_build_object('orderId',o.id,'coins',o.coins,'priceCents',o.price_cents,'createdAt',o.created_at,
  'state',case when o.status='pending' then coalesce(pending->>'state','review')
   when exists(select 1 from beta_internal.recharge_lab_adverse a where a.order_id=o.id and a.kind='full_reversal') then 'reversed'
   when exists(select 1 from beta_internal.recharge_lab_adverse a where a.order_id=o.id) then 'held'
   else 'credited' end,
  'needsReview',exists(select 1 from beta_internal.recharge_lab_notifications n where n.order_id=o.id and n.outcome='review')) as row_data
  from beta_internal.recharge_lab_orders o where o.buyer_id=uid order by o.created_at desc,o.id desc limit 10
 ) rows;
 select jsonb_build_object('credited',credited_coins,'reversed',reversed_coins,'held',held_coins)
 into totals from beta_internal.recharge_lab_reconciliation(uid);
 return jsonb_build_object('mode','sandbox','eligible',eligible,'enabled',coalesce(gate,false) and eligible,
 'packages',packages,'pending',pending,'history',history,'totals',totals);
end$$;

create function public.babo_beta_recharge_status()
returns jsonb language sql stable security invoker set search_path='' as $$
 select beta_internal.recharge_client_status()
$$;
revoke all on function beta_internal.recharge_client_status(),public.babo_beta_recharge_status() from public,anon,authenticated,service_role;
grant execute on function beta_internal.recharge_client_status(),public.babo_beta_recharge_status() to authenticated;
